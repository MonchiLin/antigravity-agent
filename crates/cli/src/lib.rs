//! The command line: shows the quota the app saved, the usage and the tasks, and has the
//! app open projects. Never changes the saved data, and never prints sign-ins.

use std::io::{IsTerminal, Write};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::{env, fs};

use serde::Serialize;
use time::{Duration, OffsetDateTime, UtcOffset};

use antigravity_agent_core::alerts::is_past;
use antigravity_agent_core::arguments::{FOLDER, PROJECT, USE};
use antigravity_agent_core::model::{now, Account, Data, Project, Quota, QuotaBucket};
use antigravity_agent_core::remote;
use antigravity_agent_core::switch::plain;
use antigravity_agent_core::{agy, desktop, prices, talks, tasks, usage};

const HELP: &str = "\
Shows the quota, usage and tasks of your Antigravity Agent accounts and opens projects.

Usage:
  antigravity-agent-cli quota [--json] [--emails]
  antigravity-agent-cli usage [days] [--json]
  antigravity-agent-cli tasks [--json]
  antigravity-agent-cli project <folder> [--json]
  antigravity-agent-cli use <account> <folder>
  antigravity-agent-cli open <folder or project name>

quota   What each account has left, as of the app's last check.
        --json    For other programs.
        --emails  Include the accounts' email addresses.
usage   Tokens in the conversations of today, or of the last days, and what they would
        cost with an API key.
tasks   What agy is working on, and what is waiting for your answer.
project Which account the project in a folder uses.
use     Sets the account of a folder, given by the account's name or ID. Adds the
        folder as a project if it isn't one yet.
open    Opens a project from the app in a terminal, with its account.
";

/// The format of the JSON output. Goes up when something in it changes its meaning.
const FORMAT: u32 = 1;

#[derive(Serialize)]
struct Output {
    version: u32,
    accounts: Vec<AccountOutput>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ProjectOutput {
    version: u32,
    /// Nothing if the folder isn't a project.
    name: Option<String>,
    account_id: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct AccountOutput {
    id: String,
    name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    email: Option<String>,
    plan: Option<String>,
    paused: bool,
    /// Why the last check failed, such as "signed_out".
    problem: Option<String>,
    /// In seconds since 1970.
    checked_at: Option<u64>,
    limits: Vec<LimitOutput>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct LimitOutput {
    models: String,
    window: String,
    /// From 0 to 1. Nothing if it has reset since the last check.
    remaining: Option<f64>,
    resets_at: Option<String>,
    /// When it is used up at the recent pace, if before the reset. In seconds.
    runs_out_at: Option<u64>,
    /// The weekly limit of the same models is used up, so what is left here can't be used.
    week_used_up: bool,
}

/// Does what the arguments of this program ask for, and returns its exit code. The
/// identifier names the folder of the app whose data is read.
pub fn run(identifier: &str) -> i32 {
    let args: Vec<String> = env::args().skip(1).collect();
    let args: Vec<&str> = args.iter().map(String::as_str).collect();
    let result = match args.as_slice() {
        [] | ["help" | "--help" | "-h"] => Ok(HELP.to_owned()),
        ["--version" | "-V"] => Ok(format!("{}\n", env!("CARGO_PKG_VERSION"))),
        ["quota", options @ ..] => quota(identifier, options),
        ["usage", options @ ..] => used(identifier, options),
        ["tasks"] => working(identifier, false),
        ["tasks", "--json"] => working(identifier, true),
        ["tasks", other, ..] => Err(format!("Unknown option: {other}")),
        ["project", folder] => project(identifier, folder, false),
        ["project", folder, "--json"] => project(identifier, folder, true),
        ["project", ..] => Err("Say which folder.".to_owned()),
        ["use", account, folder] => use_account(identifier, account, folder),
        ["use", ..] => Err("Say which account to use, and for which folder.".to_owned()),
        ["open", project] => open(identifier, project),
        ["open"] => Err("Say which project to open: a folder or a name.".to_owned()),
        [other, ..] => Err(format!("Unknown command: {other}\n\n{HELP}")),
    };
    match result {
        Ok(text) => {
            // Whoever reads it may have stopped listening, which is fine.
            let _ = std::io::stdout().write_all(text.as_bytes());
            0
        }
        Err(text) => {
            let _ = writeln!(std::io::stderr(), "{}", text.trim_end());
            1
        }
    }
}

fn quota(identifier: &str, options: &[&str]) -> Result<String, String> {
    if let Some(other) = options.iter().find(|o| !["--json", "--emails"].contains(o)) {
        return Err(format!("Unknown option: {other}"));
    }
    let data = read(identifier)?;
    let emails = options.contains(&"--emails");
    let accounts: Vec<AccountOutput> = data
        .accounts
        .iter()
        .map(|account| describe(account, &data.settings.hidden_models, emails))
        .collect();
    if options.contains(&"--json") {
        let output = Output {
            version: FORMAT,
            accounts,
        };
        return serde_json::to_string_pretty(&output)
            .map(|text| text + "\n")
            .map_err(|e| e.to_string());
    }
    if accounts.is_empty() {
        return Ok("No accounts yet. Add one in Antigravity Agent.\n".to_owned());
    }
    let texts: Vec<String> = accounts.iter().map(text).collect();
    Ok(texts.join("\n"))
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct UsageOutput {
    version: u32,
    /// Today counts as one.
    days: u32,
    /// The sum of the lines below.
    total: Sum,
    lines: Vec<UsageLine>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct UsageLine {
    /// Nothing for an account that was removed.
    account: Option<String>,
    account_id: String,
    model: String,
    #[serde(flatten)]
    sum: Sum,
}

#[derive(Default, Serialize)]
#[serde(rename_all = "camelCase")]
struct Sum {
    /// Without the cached part.
    input: u64,
    cached: u64,
    output: u64,
    /// In US dollars at the API list prices effective on the usage date. Nothing when no price is known.
    cost: Option<f64>,
    /// Estimated savings from reading cache instead of regular input, in US dollars.
    cache_savings: Option<f64>,
    /// Unique UTC effective dates (`YYYY-MM-DD`) of the rates applied.
    effective_dates: Vec<String>,
    /// Some of it has no known price, historical rate, or cache write count.
    partly: bool,
    missing_model: bool,
    missing_history: bool,
    missing_cache_write: bool,
}

impl Sum {
    fn add(&mut self, [input, cached, output]: [u64; 3], quote: &prices::Quote) {
        self.input += input;
        self.cached += cached;
        self.output += output;
        if let Some(cost) = quote.cost {
            self.cost = Some(self.cost.unwrap_or(0.0) + cost);
        }
        if let Some(savings) = quote.cache_savings {
            self.cache_savings = Some(self.cache_savings.unwrap_or(0.0) + savings);
        }
        for date in &quote.effective_dates {
            if !self.effective_dates.contains(date) {
                self.effective_dates.push(date.clone());
            }
        }
        self.effective_dates.sort();
        self.missing_model |= quote.missing_model;
        self.missing_history |= quote.missing_history;
        self.missing_cache_write |= quote.missing_cache_write;
        self.partly = self.missing_model || self.missing_history || self.missing_cache_write;
    }

    fn text(&self) -> String {
        let tokens = self.input + self.cached + self.output;
        let cost = match self.cost {
            Some(cost) => {
                let mut part = format!("API est. ${cost:.2}{}", if self.partly { "*" } else { "" });
                if let Some(saved) = self.cache_savings.filter(|s| *s >= 0.005) {
                    part += &format!(" (saved ${saved:.2} from cache)");
                }
                part
            }
            None => "price unknown".to_owned(),
        };
        format!("{} tokens, {cost}", grouped(tokens))
    }
}

/// Such as "1,234,567".
fn grouped(number: u64) -> String {
    let digits = number.to_string();
    let mut text = String::new();
    for (i, digit) in digits.chars().enumerate() {
        if i > 0 && (digits.len() - i).is_multiple_of(3) {
            text.push(',');
        }
        text.push(digit);
    }
    text
}

/// The accounts with their folders.
fn homes(identifier: &str, data: &Data) -> Result<Vec<(String, PathBuf)>, String> {
    let folder = data_folder().ok_or("Your user folder wasn't found.")?;
    let accounts = folder.join(identifier).join("accounts");
    Ok(data
        .accounts
        .iter()
        .map(|account| (account.id.clone(), accounts.join(&account.id)))
        .collect())
}

fn used(identifier: &str, options: &[&str]) -> Result<String, String> {
    let (mut days, mut json) = (1, false);
    for option in options {
        match (*option, option.parse::<u32>()) {
            ("--json", _) => json = true,
            (_, Ok(n)) if (1..=3650).contains(&n) => days = n,
            (other, _) => return Err(format!("Not a number of days or an option: {other}")),
        }
    }
    let data = read(identifier)?;
    let start = start_of_day(days - 1);
    let folder = data_folder().ok_or("Your user folder wasn't found.")?;
    let root = folder.join(identifier);
    let mut lines: Vec<UsageLine> = Vec::new();
    let mut total = Sum::default();
    for part in usage::usage(&root, &homes(identifier, &data)?) {
        if part.at < start {
            continue;
        }
        let tokens = [part.input, part.cached, part.output];
        total.add(tokens, &part.quote);
        let known = lines
            .iter_mut()
            .find(|line| line.account_id == part.account_id && line.model == part.model);
        if let Some(line) = known {
            line.sum.add(tokens, &part.quote);
        } else {
            let account = data.accounts.iter().find(|a| a.id == part.account_id);
            let mut sum = Sum::default();
            sum.add(tokens, &part.quote);
            lines.push(UsageLine {
                account: account.map(|a| a.name.clone()),
                account_id: part.account_id,
                model: part.model,
                sum,
            });
        }
    }
    lines.sort_by_key(|line| std::cmp::Reverse(line.sum.input + line.sum.cached + line.sum.output));
    if json {
        return to_json(&UsageOutput {
            version: FORMAT,
            days,
            total,
            lines,
        });
    }
    let when = if days == 1 {
        "Today".to_owned()
    } else {
        format!("Last {days} days")
    };
    if lines.is_empty() {
        return Ok(format!("{when}: nothing used\n"));
    }
    let mut text = format!("{when}: {}\n", total.text());
    for line in &lines {
        let account = line.account.as_deref().unwrap_or("removed accounts");
        let model = if line.model.is_empty() {
            "unknown model"
        } else {
            &line.model
        };
        text += &format!(
            "  {}, {}: {}\n",
            visible(account),
            visible(model),
            line.sum.text()
        );
    }
    if !total.effective_dates.is_empty() {
        text += &format!(
            "API-equivalent estimates (not subscription charges), effective {}.\n",
            total.effective_dates.join(", ")
        );
    }
    if total.missing_model {
        text += "* Excludes models whose price isn't known.\n";
    }
    if total.missing_history {
        text += "* Excludes usage before historical pricing starts.\n";
    }
    if total.missing_cache_write {
        text += "* Cache write tokens aren't recorded by agy and are excluded (e.g. Gemini 4 1.25x input from 2027-01-12).\n";
    }
    Ok(text)
}

/// When a day began on this computer, in seconds since 1970. Not every day has 24 hours, or
/// begins at midnight.
fn start_of_day(days_ago: u32) -> i64 {
    let date = |at: OffsetDateTime| {
        // Without the time zone the day of the world has to do.
        let offset = UtcOffset::local_offset_at(at).unwrap_or(UtcOffset::UTC);
        at.to_offset(offset).date()
    };
    let day = date(OffsetDateTime::now_utc()) - Duration::days(days_ago.into());
    // Nowhere on earth it has begun yet.
    let mut at = day.midnight().assume_utc() - Duration::DAY;
    while date(at) < day {
        at += Duration::minutes(15);
    }
    at.unix_timestamp()
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct TasksOutput {
    version: u32,
    tasks: Vec<TaskOutput>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct TaskOutput {
    account: String,
    account_id: String,
    /// Of the conversation.
    id: String,
    title: String,
    folder: Option<String>,
    /// "terminal" or "app".
    place: talks::Place,
    waiting: bool,
    /// When the user asked for it, in seconds since 1970.
    since: u64,
}

fn working(identifier: &str, json: bool) -> Result<String, String> {
    let data = read(identifier)?;
    let homes = homes(identifier, &data)?;
    let open = homes
        .iter()
        .filter(|(_, home)| desktop::is_running(home))
        .map(|(id, _)| id.clone())
        .collect();
    let list: Vec<TaskOutput> = tasks::current(&homes, &open)
        .into_iter()
        .map(|task| TaskOutput {
            account: data
                .accounts
                .iter()
                .find(|a| a.id == task.account_id)
                .map_or_else(String::new, |a| a.name.clone()),
            account_id: task.account_id,
            id: task.id,
            title: task.title,
            folder: task.folder,
            place: task.place,
            waiting: task.state == talks::State::Waiting,
            since: task.since,
        })
        .collect();
    if json {
        return to_json(&TasksOutput {
            version: FORMAT,
            tasks: list,
        });
    }
    if list.is_empty() {
        return Ok("Nothing is running.\n".to_owned());
    }
    let mut text = String::new();
    for task in &list {
        let state = if task.waiting {
            "waiting for you"
        } else {
            "working"
        };
        let title = task.title.lines().next().unwrap_or_default();
        let title = if title.is_empty() { "untitled" } else { title };
        let since = duration(now().saturating_sub(task.since));
        text += &format!(
            "{}: {} ({state}, asked {since} ago)\n",
            visible(&task.account),
            visible(title)
        );
    }
    Ok(text)
}

fn to_json(output: &impl Serialize) -> Result<String, String> {
    serde_json::to_string_pretty(output)
        .map(|text| text + "\n")
        .map_err(|e| e.to_string())
}

fn describe(account: &Account, hidden: &[String], emails: bool) -> AccountOutput {
    let quota = account.quota.as_ref().map(|quota| quota.without(hidden));
    AccountOutput {
        id: account.id.clone(),
        name: account.name.clone(),
        email: account.email.clone().filter(|_| emails),
        plan: account.plan.as_ref().map(|plan| plan.name.clone()),
        paused: account.paused,
        problem: account.problem.as_ref().map(|problem| problem.code.clone()),
        checked_at: quota.as_ref().map(|quota| quota.updated_at),
        limits: quota.map(limits).unwrap_or_default(),
    }
}

fn limits(quota: Quota) -> Vec<LimitOutput> {
    quota
        .groups
        .into_iter()
        .flat_map(|group| {
            let blocked: Vec<bool> = group.buckets.iter().map(|b| group.is_blocked(b)).collect();
            let models = group.name;
            group
                .buckets
                .into_iter()
                .zip(blocked)
                .map(move |(bucket, blocked)| {
                    let QuotaBucket {
                        window,
                        remaining,
                        resets_at,
                        runs_out,
                        ..
                    } = bucket;
                    // After its reset the old number says nothing any more.
                    let old = is_past(resets_at.as_deref());
                    LimitOutput {
                        models: models.clone(),
                        window,
                        remaining: (!old).then_some(remaining),
                        resets_at: resets_at.filter(|_| !old),
                        runs_out_at: runs_out.filter(|_| !old && !blocked),
                        week_used_up: blocked,
                    }
                })
        })
        .collect()
}

fn text(account: &AccountOutput) -> String {
    let mut line = visible(&account.name);
    if let Some(email) = &account.email {
        line += &format!(" <{}>", visible(email));
    }
    if let Some(plan) = &account.plan {
        line += &format!(" ({})", visible(plan));
    }
    if account.paused {
        line += ", paused";
    }
    if let Some(problem) = &account.problem {
        line += &format!(", {}", problem.replace('_', " "));
    }
    match account.checked_at {
        Some(at) => line += &format!(", checked {} ago", duration(now().saturating_sub(at))),
        None => line += ", not checked yet",
    }
    line.push('\n');
    for limit in &account.limits {
        line += &format!("  {}, {}: ", visible(&limit.models), visible(&limit.window));
        line += &match limit.remaining {
            _ if limit.week_used_up => "weekly quota used up".to_owned(),
            // Rounded down, like in the window.
            Some(left) => format!("{:.0}% left", (left * 100.0).floor()),
            None => "reset since the last check".to_owned(),
        };
        let resets = limit.resets_at.as_deref().filter(|_| !limit.week_used_up);
        if let Some(wait) = resets.and_then(until) {
            line += &format!(", resets in {}", duration(wait));
        }
        line.push('\n');
    }
    line
}

/// Without characters that could control the terminal.
fn visible(text: &str) -> String {
    text.chars().filter(|c| !c.is_control()).collect()
}

fn until(time: &str) -> Option<u64> {
    let format = time::format_description::well_known::Rfc3339;
    let at = OffsetDateTime::parse(time, &format).ok()?;
    u64::try_from(at.unix_timestamp()).ok()?.checked_sub(now())
}

fn duration(seconds: u64) -> String {
    let minutes = seconds / 60;
    match (minutes / 1440, minutes / 60 % 24, minutes % 60) {
        (0, 0, minutes) => format!("{minutes} min"),
        (0, hours, minutes) => format!("{hours} hr {minutes} min"),
        (days, hours, _) => format!("{days} d {hours} hr"),
    }
}

/// The projects in this folder, however it is written.
fn in_folder<'a>(data: &'a Data, folder: &str) -> Vec<&'a Project> {
    let Ok(wanted) = Path::new(folder).canonicalize() else {
        return Vec::new();
    };
    let wanted = plain(&wanted);
    data.projects
        .iter()
        .filter(|project| {
            let path = Path::new(&project.path);
            // Looking at a folder in WSL would start it.
            let here = remote::place(&project.path).is_none();
            plain(path) == wanted || here && path.canonicalize().is_ok_and(|p| plain(&p) == wanted)
        })
        .collect()
}

fn project(identifier: &str, folder: &str, json: bool) -> Result<String, String> {
    let data = read(identifier)?;
    let project = in_folder(&data, folder).first().copied();
    let account = project
        .and_then(|p| p.account_id.as_ref())
        .and_then(|id| data.accounts.iter().find(|a| a.id == *id));
    if json {
        let output = ProjectOutput {
            version: FORMAT,
            name: project.map(|p| p.name.clone()),
            account_id: account.map(|a| a.id.clone()),
        };
        return serde_json::to_string_pretty(&output)
            .map(|text| text + "\n")
            .map_err(|e| e.to_string());
    }
    let project = project.ok_or("This folder isn't a project in Antigravity Agent.")?;
    Ok(format!(
        "{}: {}\n",
        visible(&project.name),
        account.map_or("no account".to_owned(), |a| visible(&a.name))
    ))
}

/// The app would take over this terminal's account as if it were the user.
fn refuse_inside_account() -> Result<(), String> {
    if env::var_os(agy::FILE_STORAGE).is_none() {
        return Ok(());
    }
    Err("This terminal belongs to one of your accounts. Run this in a terminal you opened yourself.".to_owned())
}

fn use_account(identifier: &str, wanted: &str, folder: &str) -> Result<String, String> {
    refuse_inside_account()?;
    let data = read(identifier)?;
    let mut found: Vec<_> = data.accounts.iter().filter(|a| a.id == wanted).collect();
    if found.is_empty() {
        found = data.accounts.iter().filter(|a| a.name == wanted).collect();
    }
    let account = match found.as_slice() {
        [account] => *account,
        [] => return Err(format!("There is no account called “{wanted}”.")),
        _ => {
            return Err(format!(
                "Several accounts are called “{wanted}”. Give the ID from “quota --json” instead."
            ))
        }
    };
    let path = std::path::absolute(folder).map_err(|e| e.to_string())?;
    if !path.is_dir() {
        return Err(format!("There is no folder “{folder}”."));
    }
    // As the app knows it, so that it doesn't become a second project.
    let path = in_folder(&data, folder)
        .first()
        .map_or_else(|| path.to_string_lossy().into_owned(), |p| p.path.clone());
    start(&[&format!("{USE}{}", account.id), &format!("{FOLDER}{path}")])
        .map_err(|e| format!("Antigravity Agent couldn't be started: {e}"))?;
    Ok(String::new())
}

fn open(identifier: &str, wanted: &str) -> Result<String, String> {
    refuse_inside_account()?;
    let data = read(identifier)?;
    let mut found = in_folder(&data, wanted);
    if found.is_empty() {
        found = data.projects.iter().filter(|p| p.name == wanted).collect();
    }
    let project = match found.as_slice() {
        [project] => *project,
        [] => {
            return Err(format!(
                "There is no project for “{wanted}”. Add its folder in Antigravity Agent first."
            ))
        }
        _ => {
            return Err(format!(
                "Several projects are called “{wanted}”. Give the folder instead."
            ))
        }
    };
    let account = project
        .account_id
        .as_ref()
        .and_then(|id| data.accounts.iter().find(|a| a.id == *id))
        .ok_or_else(|| format!("Choose an account for “{}” first.", project.name))?;
    if account.paused {
        return Err(format!("The account “{}” is paused.", account.name));
    }
    start(&[&format!("{PROJECT}{}", project.id)])
        .map_err(|e| format!("Antigravity Agent couldn't be started: {e}"))?;
    // Only for people: scripts have the exit code.
    Ok(if std::io::stdout().is_terminal() {
        format!("Opening {} as {}\n", project.name, account.name)
    } else {
        String::new()
    })
}

/// Hands the arguments to the app, starting it if it isn't running.
fn start(arguments: &[&str]) -> std::io::Result<()> {
    let name = format!("antigravity-agent{}", env::consts::EXE_SUFFIX);
    // Through a link, the app is where the real program is.
    let program = env::current_exe()?.canonicalize()?.with_file_name(name);
    let mut command = Command::new(program);
    command
        .args(arguments)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    // It goes on after this terminal is closed.
    #[cfg(unix)]
    std::os::unix::process::CommandExt::process_group(&mut command, 0);
    command.spawn().map(drop)
}

/// The saved data as it is. Damaged data is left for the app to deal with.
fn read(identifier: &str) -> Result<Data, String> {
    let folder = data_folder().ok_or("Your user folder wasn't found.")?;
    let file = folder.join(identifier).join("state.json");
    match fs::read(&file) {
        Ok(bytes) => serde_json::from_slice(&bytes).map_err(|_| {
            "The saved list can't be read. Open Antigravity Agent to repair it.".into()
        }),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(Data::default()),
        Err(e) => Err(format!("The saved list can't be read: {e}")),
    }
}

/// The same folder Tauri uses. In an account's terminal the usual variables point to
/// the account's folder, so there the system is asked for the user's own.
#[cfg(windows)]
fn data_folder() -> Option<PathBuf> {
    env::var_os("LOCALAPPDATA").map(PathBuf::from)
}

#[cfg(unix)]
fn data_folder() -> Option<PathBuf> {
    let inside = env::var_os(agy::FILE_STORAGE).is_some();
    let home = if inside {
        own_home()?
    } else {
        PathBuf::from(env::var_os("HOME")?)
    };
    if cfg!(target_os = "macos") {
        return Some(home.join("Library/Application Support"));
    }
    let set = env::var_os("XDG_DATA_HOME")
        .map(PathBuf::from)
        .filter(|path| path.is_absolute());
    Some(set.unwrap_or_else(|| home.join(".local/share")))
}

#[cfg(unix)]
fn own_home() -> Option<PathBuf> {
    use std::os::unix::ffi::OsStrExt;
    // SAFETY: this program has one thread, so nothing else changes the entry while its
    // text is copied.
    unsafe {
        let entry = libc::getpwuid(libc::getuid()).as_ref()?;
        let home = entry.pw_dir.as_ref()?;
        let home = std::ffi::CStr::from_ptr(home).to_bytes();
        Some(PathBuf::from(std::ffi::OsStr::from_bytes(home)))
    }
}
