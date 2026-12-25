//! Opens a terminal that runs agy with an account's own home directory.

use std::ffi::OsString;
use std::path::Path;
use std::process::Command;

use crate::terminals::terminals;
#[cfg(target_os = "linux")]
use crate::terminals::LINUX_TERMINALS;
#[cfg(windows)]
use crate::terminals::{powershell_7, windows_terminal};

use crate::core::Core;
use crate::model::{now, Account, Problem, Project, Result};
use crate::{accounts, agents, agy, copies, git, remote, share, switch, talks};

#[derive(Clone, Copy)]
pub enum Start<'a> {
    New,
    /// A new conversation that begins with this message of the user.
    Message(&'a str),
    /// One of the project's earlier conversations.
    Conversation(&'a str),
    /// agy's own web page. It prints the address, which contains a sign-in token,
    /// so opening it is left to the user and nothing here reads it.
    Browser,
}

/// The title of the terminal, by which it is found again.
pub fn title(project: &str, account: &str) -> String {
    // Windows Terminal splits its arguments at semicolons.
    format!("{project} · {account}").replace(';', ",")
}

fn free_port() -> std::io::Result<u16> {
    let listener = std::net::TcpListener::bind((std::net::Ipv4Addr::LOCALHOST, 0))?;
    Ok(listener.local_addr()?.port())
}

/// These are set elsewhere here, or would take agy away from the project.
const MANAGED: &[&str] = &[
    "model",
    "mode",
    "conversation",
    "resume",
    "continue",
    "c",
    "r",
    "print",
    "prompt",
    "p",
    "hub",
    "server",
    "prompt-interactive",
    "remote-control",
    "i",
];

/// Splits what the user typed into arguments. Quotes keep words together. No shell
/// is involved, so nothing in it is run or replaced.
pub fn arguments(text: &str) -> Result<Vec<String>> {
    let mut all = Vec::new();
    let mut word: Option<String> = None;
    let mut quote = None;
    for c in text.chars() {
        match quote {
            Some(open) if c == open => quote = None,
            None if c == '"' || c == '\'' => {
                quote = Some(c);
                // An empty pair of quotes is an empty argument.
                word.get_or_insert_default();
            }
            None if c.is_whitespace() => all.extend(word.take()),
            _ => word.get_or_insert_default().push(c),
        }
    }
    if quote.is_some() {
        return Err(Problem::new("args_quote"));
    }
    all.extend(word);
    if all.first().is_some_and(|first| !first.starts_with('-')) {
        // Would be read as a command, such as "logout".
        return Err(Problem::with("args_command", &all[0]));
    }
    for arg in all.iter().filter(|arg| arg.starts_with('-')) {
        let name = arg
            .trim_start_matches('-')
            .split('=')
            .next()
            .unwrap_or_default();
        if name.starts_with("dangerously") {
            return Err(Problem::with("args_dangerous", arg));
        }
        if name.is_empty() || MANAGED.contains(&name) {
            return Err(Problem::with("args_managed", arg));
        }
    }
    Ok(all)
}

/// Windows can't start longer commands, and there each character becomes almost three.
const LONGEST: usize = 6000;

/// The first message as an argument for agy.
fn message(text: &str) -> Result<String> {
    let text = text.replace("\r\n", "\n");
    // A terminal would act on the other control characters.
    let text: String = text
        .trim()
        .chars()
        .filter(|c| matches!(c, '\n' | '\t') || !c.is_control())
        .collect();
    if text.is_empty() {
        return Err(Problem::new("message_empty"));
    }
    // Quotes and backslashes are doubled on the way, and an emoji counts as two.
    let length: usize = text
        .chars()
        .map(|c| {
            if matches!(c, '"' | '\'' | '\\' | '‘' | '’' | '‚' | '‛') {
                2
            } else {
                c.len_utf16()
            }
        })
        .sum();
    if length > LONGEST {
        return Err(Problem::with("message_long", LONGEST));
    }
    Ok(format!("--prompt-interactive={text}"))
}

/// Whether the user decided about the model of this project, also with arguments. agy
/// doesn't start with an effort that contradicts its model.
fn chooses_model(project: &Project, more: &[String]) -> bool {
    let typed = more.iter().any(|arg| {
        let name = arg.trim_start_matches('-').split('=').next();
        arg.starts_with('-') && matches!(name, Some("effort" | "settings"))
    });
    typed || project.model.is_some() || project.effort.is_some()
}

/// Opens the project in a terminal. Tells whether it got the model that was chosen
/// for it.
pub async fn open_project_at(app: &Core, project_id: &str, start: Start<'_>) -> Result<bool> {
    open_as(app, project_id, start, None, None).await
}

/// The same, but with another account than the project's, or in one of its copies. The
/// project keeps its own.
pub async fn open_as(
    app: &Core,
    project_id: &str,
    start: Start<'_>,
    account: Option<&str>,
    copy: Option<&Path>,
) -> Result<bool> {
    let (project, terminal) = {
        let store = app.store();
        let data = store.data();
        let project = data
            .projects
            .iter()
            .find(|p| p.id == project_id)
            .cloned()
            .ok_or_else(|| Problem::new("project_missing"))?;
        (project, data.settings.terminal.clone())
    };
    let account_id = account
        .map(str::to_owned)
        .or_else(|| project.account_id.clone())
        .ok_or_else(|| Problem::new("account_required"))?;
    let account = accounts::usable(app, &account_id)?;
    let folder = copy.unwrap_or(Path::new(&project.path));
    let place = remote::place(&project.path);
    if place.is_some() && !matches!(start, Start::New | Start::Message(_)) {
        return Err(Problem::new("remote_new_only"));
    }
    if place.is_none() && !folder.is_dir() {
        return Err(Problem::with("folder_missing", folder.display()));
    }
    // The project may have moved there since they were chosen.
    if place.is_some() && !project.more_folders.is_empty() {
        return Err(Problem::new("more_folders_remote"));
    }
    // agy only warns about one that is gone, and works without it.
    if let Some(gone) = project.more_folders.iter().find(|f| !Path::new(f).is_dir()) {
        return Err(Problem::with("more_folder_missing", gone));
    }
    // A conversation goes on with the agent it began with.
    let agent = project
        .agent
        .as_ref()
        .filter(|_| matches!(start, Start::New | Start::Message(_)));
    if let (Some(agent), None) = (agent, &place) {
        // agy wouldn't start at all, and the terminal would only show an error.
        let home = app.store().account_home(&account.id);
        if !agents::list(folder, Some(&home))
            .iter()
            .any(|a| a.name == *agent)
        {
            return Err(Problem::with("agent_missing", agent));
        }
    }
    let binary = agy::ready(app).await?;
    // On another system the script there looks after that.
    if place.is_none() {
        accounts::confirm(app, &account).await?;
    }
    let (home, mut env) = {
        let store = app.store();
        let home = store.account_home(&account.id);
        let env = git::environment(&home, &store.real_home, &account)?;
        (home, env)
    };
    let compact = agy::compact_at(project.compact_at);
    env.extend(compact.iter().map(|at| (agy::COMPACT, at.into())));
    share::catch_up(app, &home, &account);
    let terminal = self::terminal(terminal)?;
    let name = copies::project(std::slice::from_ref(&project), folder)
        .map_or_else(|| project.name.clone(), |(_, name)| name);
    let title = title(&name, &account.name);
    let mut args: Vec<&str> = Vec::new();
    let port;
    match start {
        Start::New => {}
        // Put at the end, after everything that belongs to agy.
        Start::Message(_) => {}
        Start::Conversation(id) => args.extend(["--conversation", id]),
        Start::Browser => {
            // agy always uses the same port, which only one project can have.
            port = free_port()
                .map_err(|e| Problem::with("terminal_failed", e))?
                .to_string();
            args.extend(["--hub", "--hub-port", &port]);
        }
    }
    // agy doesn't start at all with a model the account doesn't have. When the
    // list can't be had, the model is left out as well.
    let model = match &project.model {
        Some(model) => agy::has_model(app, &home, &model.id).await.then_some(model),
        None => None,
    };
    if let Some(model) = model {
        args.extend(["--model", &model.id]);
    }
    let more = arguments(&project.args)?;
    // agy would go on with the account's default, which is what was chosen last anywhere.
    let before = match start {
        Start::Conversation(id) if !chooses_model(&project, &more) => {
            talks::last_model(&home.join(switch::DATA), id)
        }
        _ => None,
    };
    if let Some(before) = &before {
        if agy::valid_model(before) && agy::has_model(app, &home, before).await {
            args.extend(["--model", before]);
        }
    }
    // agy refuses these for its web page. Leaving them out without a word could
    // give it more freedom than the user chose for this project.
    if matches!(start, Start::Browser)
        && (project.mode.is_some()
            || project.effort.is_some()
            || project.sandbox
            || project.agent.is_some()
            || !more.is_empty())
    {
        return Err(Problem::new("browser_options"));
    }
    if let Some(mode) = project.mode {
        args.extend(["--mode", mode.flag()]);
    }
    // Next to a model agy refuses it. One the user typed comes later and wins.
    if let (None, Some(effort)) = (&project.model, project.effort) {
        args.extend(["--effort", effort.flag()]);
    }
    // One word, so a name that begins with a dash isn't taken for an argument.
    let agent = agent.map(|agent| format!("--agent={agent}"));
    args.extend(agent.as_deref());
    if project.sandbox {
        args.push("--sandbox");
    }
    for folder in &project.more_folders {
        args.extend(["--add-dir", folder]);
    }
    // Its web page is reachable by itself, so there it isn't needed.
    if project.remote_control && !matches!(start, Start::Browser) {
        args.push("--remote-control");
    }
    args.extend(more.iter().map(String::as_str));
    // One word, so a message that begins with a dash isn't taken for an argument.
    let first;
    if let Start::Message(text) = start {
        first = message(text)?;
        args.push(&first);
    }
    match place {
        None => open(
            &terminal,
            &title,
            Some((&binary, &args)),
            &home,
            folder,
            &env,
        ),
        Some(place) => {
            let texts = remote::texts(app, &account);
            let (program, args) =
                remote::command(&place, &account, &args, compact.as_deref(), &texts)?;
            let args: Vec<&str> = args.iter().map(String::as_str).collect();
            // The program there gets its own environment.
            open(
                &terminal,
                &title,
                Some((Path::new(program), &args)),
                &home,
                &home,
                &[],
            )
        }
    }
    .map_err(|e| Problem::with("terminal_failed", e))?;
    app.update(|data| {
        accounts::mark_used(data, &account.id);
        // That was the last step.
        data.settings.guide_done = true;
        if let Some(project) = data.projects.iter_mut().find(|p| p.id == project_id) {
            project.last_opened_at = Some(now());
        }
        Ok(())
    })?;
    Ok(project.model.is_none() || model.is_some())
}

/// Opens a terminal in the folder of a project or of one of its copies, without agy. It is
/// the user's own, except that Git commits as the project's account.
pub fn open_shell(app: &Core, project_id: &str, copy: Option<&Path>) -> Result<()> {
    let store = app.store();
    let (project, chosen, account) = {
        let data = store.data();
        let project = data
            .projects
            .iter()
            .find(|p| p.id == project_id)
            .cloned()
            .ok_or_else(|| Problem::new("project_missing"))?;
        let mine = |a: &&Account| Some(&a.id) == project.account_id.as_ref();
        let account = data.accounts.iter().find(mine).cloned();
        (project, data.settings.terminal.clone(), account)
    };
    if remote::place(&project.path).is_some() {
        return Err(Problem::new("remote_new_only"));
    }
    let folder = copy.unwrap_or(Path::new(&project.path));
    if !folder.is_dir() {
        return Err(Problem::with("folder_missing", folder.display()));
    }
    let (home, env) = match &account {
        Some(account) => {
            let home = store.account_home(&account.id);
            let env = git::terminal(&home, &store.real_home, account)?;
            (home, env)
        }
        None => (store.root.clone(), Vec::new()),
    };
    let title = folder.to_string_lossy().replace(';', ",");
    open(&terminal(chosen)?, &title, None, &home, folder, &env)
        .map_err(|e| Problem::with("terminal_failed", e))
}

/// The chosen terminal, or the first one if it is gone.
fn terminal(chosen: Option<String>) -> Result<String> {
    let terminals = terminals();
    chosen
        .filter(|id| terminals.iter().any(|t| t.id == id))
        .or_else(|| terminals.first().map(|t| t.id.to_owned()))
        .ok_or_else(|| Problem::new("terminal_missing"))
}

/// Without a program the terminal only has a shell, with everything the user has set.
#[cfg(windows)]
fn open(
    terminal: &str,
    title: &str,
    program: Option<(&Path, &[&str])>,
    _home: &Path,
    folder: &Path,
    env: &[(&'static str, OsString)],
) -> std::io::Result<()> {
    use base64::Engine;
    use std::os::windows::process::CommandExt;

    // Environment variables are set inside the shell: Windows Terminal may open
    // the tab in a process that is already running and has its own environment.
    let mut script = String::new();
    for key in agy::UNSET.iter().filter(|_| program.is_some()) {
        script += &format!("Remove-Item Env:{key} -ErrorAction SilentlyContinue\n");
    }
    for (key, value) in env {
        script += &format!(
            "$env:{key} = {}\n",
            powershell_quote(&value.to_string_lossy())
        );
    }
    script += &format!("$Host.UI.RawUI.WindowTitle = {}\n", powershell_quote(title));
    script += &format!(
        "Set-Location -LiteralPath {}\n",
        powershell_quote(&folder.to_string_lossy())
    );
    if let Some((binary, args)) = program {
        script += &call(binary, args);
    }
    // The shell stays open, but the task is no longer in it.
    script += &format!(
        "\n$Host.UI.RawUI.WindowTitle = {}\n",
        powershell_quote(&folder.to_string_lossy())
    );
    let utf16: Vec<u8> = script.encode_utf16().flat_map(u16::to_le_bytes).collect();
    let encoded = base64::engine::general_purpose::STANDARD.encode(utf16);
    let options = ["-NoLogo", "-NoExit", "-EncodedCommand", &encoded];

    let shell = powershell_7()
        .filter(|_| ["wt-pwsh", "pwsh"].contains(&terminal))
        .unwrap_or_else(|| "powershell.exe".into());
    let mut command = match windows_terminal().filter(|_| terminal.starts_with("wt")) {
        Some(wt) => {
            let mut command = Command::new(wt);
            command.args(["new-tab", "--title", title]).arg(shell);
            command
        }
        None => {
            let mut command = Command::new(shell);
            command.creation_flags(0x0000_0010); // CREATE_NEW_CONSOLE
            command
        }
    };
    command.args(options).spawn().map(drop)
}

/// The lines that run a program. PowerShell 5.1 and 7 write the quotes for it in different
/// ways, and 5.1 gets some of them wrong. So they are written here, and `--%` only passes
/// them on.
#[cfg(windows)]
fn call(binary: &Path, args: &[&str]) -> String {
    let args: Vec<String> = args.iter().map(|arg| native_argument(arg)).collect();
    // 5.1 deletes a variable that is set to nothing, and the program would get its name.
    let pass = if args.is_empty() {
        ""
    } else {
        " --% %ANTIGRAVITY_AGENT_ARGS%"
    };
    // agy runs its commands with 5.1, which can't use the modules of 7. Without the
    // variable each version finds its own.
    format!(
        "& {{
$modules = $env:PSModulePath
$env:ANTIGRAVITY_AGENT_ARGS = {}
$PSNativeCommandArgumentPassing = 'Legacy'
Remove-Item Env:PSModulePath -ErrorAction SilentlyContinue
try {{
& {}{pass}
}} finally {{
$env:PSModulePath = $modules
Remove-Item Env:ANTIGRAVITY_AGENT_ARGS -ErrorAction SilentlyContinue
}}
}}
",
        powershell_quote(&args.join(" ")),
        powershell_quote(&binary.to_string_lossy())
    )
}

/// An argument the way programs on Windows read it from their command line.
#[cfg(windows)]
fn native_argument(text: &str) -> String {
    if !text.is_empty() && !text.contains(|c: char| c == '"' || c.is_whitespace()) {
        return text.to_owned();
    }
    let mut quoted = String::from("\"");
    let mut slashes = 0;
    for c in text.chars() {
        if c == '"' {
            // Backslashes count as escapes only in front of a quote.
            quoted.push_str(&"\\".repeat(slashes + 1));
        }
        slashes = if c == '\\' { slashes + 1 } else { 0 };
        quoted.push(c);
    }
    quoted.push_str(&"\\".repeat(slashes));
    quoted.push('"');
    quoted
}

/// PowerShell also treats typographic quotes as string delimiters.
#[cfg(windows)]
fn powershell_quote(text: &str) -> String {
    let mut quoted = String::from("'");
    for c in text.chars() {
        if matches!(c, '\'' | '\u{2018}' | '\u{2019}' | '\u{201A}' | '\u{201B}') {
            quoted.push(c);
        }
        quoted.push(c);
    }
    quoted.push('\'');
    quoted
}

#[cfg(unix)]
fn open(
    terminal: &str,
    title: &str,
    program: Option<(&Path, &[&str])>,
    home: &Path,
    folder: &Path,
    env: &[(&'static str, OsString)],
) -> std::io::Result<()> {
    use std::os::unix::fs::PermissionsExt;

    let quote = |text: &str| format!("'{}'", text.replace('\'', r"'\''"));
    let mut script = String::from("#!/bin/sh\n");
    for key in agy::UNSET.iter().filter(|_| program.is_some()) {
        script += &format!("unset {key}\n");
    }
    for (key, value) in env {
        script += &format!("export {key}={}\n", quote(&value.to_string_lossy()));
    }
    script += &format!("printf '\\033]0;%s\\007' {}\n", quote(title));
    script += &format!("cd {} || exit 1\n", quote(&folder.to_string_lossy()));
    if let Some((binary, args)) = program {
        script += &quote(&binary.to_string_lossy());
        for arg in args {
            script += &format!(" {}", quote(arg));
        }
        script.push('\n');
    }
    // Leave a shell open so errors stay readable. The task is no longer in it.
    script += &format!(
        "printf '\\033]0;%s\\007' {}\n",
        quote(&folder.to_string_lossy())
    );
    script += "exec \"${SHELL:-/bin/sh}\"\n";
    // Not the same, or one could be replaced before its terminal has read it.
    let name = if program.is_some() {
        "open.command"
    } else {
        "shell.command"
    };
    let file = home.join(name);
    std::fs::write(&file, script)?;
    std::fs::set_permissions(&file, std::fs::Permissions::from_mode(0o700))?;

    #[cfg(target_os = "macos")]
    let mut command = {
        let mut command = Command::new("open");
        command.args(["-a", terminal]);
        command
    };
    #[cfg(target_os = "linux")]
    let mut command = {
        let mut command = Command::new(terminal);
        if let Some((_, _, args)) = LINUX_TERMINALS.iter().find(|(id, _, _)| *id == terminal) {
            command.args(*args);
        }
        command
    };
    let mut child = command.arg(file).spawn()?;
    // Collect the exit status so no zombie process is left behind.
    std::thread::spawn(move || child.wait());
    Ok(())
}
