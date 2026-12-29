//! Runs the official `agy` binary inside an account's own home directory.
//!
//! agy reads and writes its sign-in there by itself. Only `local` handles a
//! credential, when the user copies an existing sign-in.

use std::ffi::OsString;
use std::fs;
use std::io::{self, Read};
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::atomic::Ordering;
use std::time::{Duration, SystemTime};

use serde::{Deserialize, Serialize};
use serde_json::Value;
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
use tokio::process::{Child, Command};

use crate::core::Core;
use crate::model::{
    now, AgyInfo, Model, Plan, Problem, Project, Quota, QuotaBucket, QuotaGroup, Result, USED_UP,
};
use crate::proxy;
use crate::share::Extra;
use crate::{alone, leftovers, usage};

/// First version with `login --no-browser` and `usage --json` as used here.
pub const MINIMUM: (u32, u32, u32) = (1, 5, 28);

/// First version with a web page of its own.
const BROWSER: (u32, u32, u32) = (1, 6, 0);

pub fn has_browser(version: &str) -> bool {
    parse_version(version).is_some_and(|v| v >= BROWSER)
}

/// Keeps the sign-in in the account's home. Without it agy uses the system
/// credential store, which every account on this computer shares.
pub const FILE_STORAGE: &str = "AGY_CLI_FORCE_FILE_TOKEN_STORAGE";

/// Variables that would make agy use another sign-in, project or endpoint.
pub const UNSET: &[&str] = &[
    "GEMINI_API_KEY",
    "GOOGLE_API_KEY",
    "GOOGLE_APPLICATION_CREDENTIALS",
    "GOOGLE_CLOUD_PROJECT",
    "GOOGLE_CLOUD_LOCATION",
    "GOOGLE_GENAI_USE_VERTEXAI",
    "GOOGLE_GEMINI_BASE_URL",
    "CLOUD_CODE_URL",
    "AGY_ADC_AUTH",
    "JETSKI_OAUTH_TOKEN",
    "ANTIGRAVITY_GEMINI_DIR",
    "ANTIGRAVITY_APP_DATA_DIR",
    "GEMINI_HOME",
];

/// The environment that separates one account from every other sign-in.
pub fn environment(
    home: &Path,
    real_home: &Path,
    share_dev_config: bool,
) -> Vec<(&'static str, OsString)> {
    let mut env: Vec<(&'static str, OsString)> = vec![
        ("HOME", home.into()),
        ("USERPROFILE", home.into()),
        (FILE_STORAGE, "true".into()),
    ];
    if share_dev_config {
        // These tools look in the home directory, which now points elsewhere.
        let shared: [(&'static str, &[&str]); 6] = [
            ("GIT_CONFIG_GLOBAL", &[".gitconfig", ".config/git/config"]),
            ("CARGO_HOME", &[".cargo"]),
            ("RUSTUP_HOME", &[".rustup"]),
            ("NPM_CONFIG_USERCONFIG", &[".npmrc"]),
            ("GOPATH", &["go"]),
            ("GRADLE_USER_HOME", &[".gradle"]),
        ];
        for (key, candidates) in shared {
            if std::env::var_os(key).is_some() {
                continue;
            }
            if let Some(path) = candidates
                .iter()
                .map(|c| real_home.join(c))
                .find(|p| p.exists())
            {
                env.push((key, path.into()));
            }
        }
    }
    env
}

pub fn command(app: &Core, binary: &Path, home: &Path) -> Command {
    for_account(app, home, Command::new(binary))
}

/// Every agy that works for an account goes through here, so that none forgets its proxy.
fn for_account(app: &Core, home: &Path, mut command: Command) -> Command {
    command
        .current_dir(home)
        .envs(environment(home, &app.store().real_home, false))
        .envs(account_proxy(app, home))
        .env("AGY_CLI_DISABLE_AUTO_UPDATE", "true")
        .env("NO_COLOR", "1")
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true);
    for key in UNSET {
        command.env_remove(key);
    }
    #[cfg(windows)]
    command.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    command
}

pub fn stamp(path: &Path) -> Option<(u64, SystemTime)> {
    let meta = fs::metadata(path).ok()?;
    Some((meta.len(), meta.modified().ok()?))
}

/// Whether the program knows the switch that keeps sign-ins apart. Programs
/// ignore variables they don't know, so asking them would not reveal it.
pub fn keeps_accounts_apart(program: &Path) -> io::Result<bool> {
    let switch = memchr::memmem::Finder::new(FILE_STORAGE);
    let mut file = fs::File::open(program)?;
    let mut buffer = vec![0; 1024 * 1024];
    let mut kept = 0;
    loop {
        let read = file.read(&mut buffer[kept..])?;
        if read == 0 {
            return Ok(false);
        }
        let end = kept + read;
        if switch.find(&buffer[..end]).is_some() {
            return Ok(true);
        }
        // The name may be split across two reads.
        kept = end.min(FILE_STORAGE.len() - 1);
        buffer.copy_within(end - kept..end, 0);
    }
}

/// The download is over 100 MB, which takes a while on a slow connection.
pub const INSTALL_TIME: Duration = Duration::from_secs(60 * 60);

pub fn candidates(real_home: &Path) -> Vec<PathBuf> {
    let name = if cfg!(windows) { "agy.exe" } else { "agy" };
    let mut dirs: Vec<PathBuf> = std::env::var_os("PATH")
        .map(|path| std::env::split_paths(&path).collect())
        .unwrap_or_default();
    // Apps opened from the desktop often don't get the shell's PATH.
    if cfg!(windows) {
        dirs.push(real_home.join("AppData/Local/agy/bin"));
    } else {
        dirs.push(real_home.join(".local/bin"));
        dirs.push("/opt/homebrew/bin".into());
        dirs.push("/usr/local/bin".into());
    }
    dirs.into_iter().map(|dir| dir.join(name)).collect()
}

/// macOS and virus scanners check a new program before it runs for the first time,
/// which has taken over half a minute.
const FIRST_RUN: Duration = Duration::from_secs(120);

pub async fn version(binary: &Path) -> Option<String> {
    let mut command = Command::new(binary);
    command
        .arg("--version")
        .env("AGY_CLI_DISABLE_AUTO_UPDATE", "true")
        .stdin(Stdio::null())
        .kill_on_drop(true);
    #[cfg(windows)]
    command.creation_flags(0x0800_0000);
    let output = tokio::time::timeout(FIRST_RUN, command.output())
        .await
        .ok()?
        .ok()?;
    let text = String::from_utf8_lossy(&output.stdout).into_owned();
    text.split_whitespace()
        .map(|word| word.trim_start_matches('v'))
        .find(|word| parse_version(word).is_some())
        .map(str::to_owned)
}

pub fn parse_version(text: &str) -> Option<(u32, u32, u32)> {
    let mut parts = text.split(['-', '+']).next()?.split('.');
    let version = (
        parts.next()?.parse().ok()?,
        parts.next()?.parse().ok()?,
        parts.next()?.parse().ok()?,
    );
    parts.next().is_none().then_some(version)
}

/// Moves the point at which agy sums up a conversation by itself. Known since 1.5.15.
pub const COMPACT: &str = "AGY_CLI_AUTO_COMPACT_OVERRIDE";

/// Its value. Only what makes sense: below it would sum up all the time, and above there
/// is no room left to do it.
pub fn compact_at(percent: Option<u8>) -> Option<String> {
    percent.map(|n| format!("{}%", n.clamp(20, 95)))
}

/// Google's page of releases, which leads to the newest one.
pub const RELEASES: &str = "https://github.com/google-antigravity/antigravity-cli/releases/latest";

/// The version at the end of the address that page leads to.
pub fn released(address: &str) -> Option<String> {
    let (_, tag) = address.rsplit_once("/releases/tag/")?;
    let version = tag.trim_start_matches('v');
    // Not one for testing.
    let plain = version.chars().all(|c| c.is_ascii_digit() || c == '.');
    (plain && parse_version(version).is_some()).then(|| version.to_owned())
}

/// The newer version, if there is one.
pub fn newer(known: &str, newest: Option<&str>) -> Option<String> {
    let newest = newest?;
    (parse_version(newest)? > parse_version(known)?).then(|| newest.to_owned())
}

pub fn parse_quota(json: &[u8]) -> Option<Quota> {
    #[derive(Deserialize)]
    struct Reply {
        status: String,
        command: ReplyCommand,
    }
    #[derive(Deserialize)]
    struct ReplyCommand {
        data: Usage,
    }
    #[derive(Deserialize)]
    struct Usage {
        groups: Vec<Group>,
    }
    #[derive(Deserialize)]
    struct Group {
        name: String,
        buckets: Vec<Bucket>,
    }
    #[derive(Deserialize)]
    struct Bucket {
        id: String,
        #[serde(default)]
        name: String,
        #[serde(default)]
        window: String,
        remaining_fraction: Option<f64>,
        reset_time: Option<String>,
        #[serde(default)]
        disabled: bool,
    }

    let reply: Reply = serde_json::from_slice(json).ok()?;
    if reply.status != "SUCCESS" {
        return None;
    }
    let groups: Vec<QuotaGroup> = reply
        .command
        .data
        .groups
        .into_iter()
        .map(|group| {
            // Then agy may turn the other limits off, but the account still has them.
            let week_used_up = group.buckets.iter().any(|b| {
                b.window == "weekly" && b.remaining_fraction.is_some_and(|left| left < USED_UP)
            });
            QuotaGroup {
                name: group.name,
                buckets: group
                    .buckets
                    .into_iter()
                    .filter(|b| !b.disabled || week_used_up)
                    .filter_map(|b| {
                        Some(QuotaBucket {
                            remaining: b.remaining_fraction?.clamp(0.0, 1.0),
                            id: b.id,
                            name: b.name,
                            window: b.window,
                            resets_at: b.reset_time,
                            runs_out: None,
                            pace: None,
                            refilled: None,
                        })
                    })
                    .collect(),
            }
        })
        .filter(|group| !group.buckets.is_empty())
        .collect();
    (!groups.is_empty()).then(|| Quota {
        groups,
        updated_at: now(),
    })
}

/// Becomes part of a command.
pub fn valid_model(id: &str) -> bool {
    !id.is_empty()
        && !id.starts_with('-')
        && id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || "-._:/@".contains(c))
}

/// One saved conversation, as agy lists it.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Conversation {
    pub id: String,
    pub title: String,
    /// In agy's words, such as "480.0 KB".
    pub size: String,
    pub bytes: f64,
    /// Day of the last change, such as "2026-12-23".
    pub day: String,
    pub open: bool,
    /// The bytes of the original that agy kept when it shrank this one.
    pub original: Option<u64>,
}

/// What shrinking gave back.
#[derive(Debug, Serialize)]
pub struct Shrunk {
    pub count: usize,
    pub freed: u64,
}

/// Turn agy's messages into something the interface can explain.
pub fn classify(text: &str) -> Problem {
    let lower = text.to_lowercase();
    let has = |needles: &[&str]| needles.iter().any(|n| lower.contains(n));
    let code = if has(&[
        "terms of service violation",
        "tos_violation",
        "submit an appeal",
    ]) {
        "blocked"
    } else if has(&["not currently available in your location"]) {
        "region"
    } else if has(&["verify your account", "validation_required"]) {
        "verify"
    } else if has(&[
        "malformed auth code",
        "invalid authorization code",
        "state mismatch",
    ]) {
        "bad_code"
    } else if has(&[
        "proxyconnect",
        "socks connect",
        "proxy authentication required",
    ]) {
        "proxy"
    } else if has(&[
        // A request that got no answer, such as `Post "https://…": EOF`.
        "post \"https://",
        "get \"https://",
        "could not verify saved credentials",
    ]) {
        "network"
    } else if has(&[
        "not signed in",
        "please sign in",
        "invalid_grant",
        "not logged in",
        "authentication required",
    ]) {
        "signed_out"
    } else if has(&[
        "dial tcp",
        "no such host",
        "deadline exceeded",
        "connection refused",
        "could not resolve host",
        "couldn't connect",
        "could not connect",
        "unable to connect",
        "failed to connect",
        "network",
    ]) {
        "network"
    } else {
        "agy_failed"
    };
    // The last line holds the final error; earlier ones are log noise.
    let detail = text
        .lines()
        .rev()
        .map(str::trim)
        .find(|line| !line.is_empty())
        .map(|line| hide_private(line).chars().take(400).collect());
    Problem {
        code: code.into(),
        detail,
        link: match code {
            "verify" | "blocked" => google_link(text),
            _ => None,
        },
    }
}

/// The page where the user can verify the account or appeal. Other links in the
/// message only explain the rules.
fn google_link(text: &str) -> Option<String> {
    let text = text.replace("\\u0026", "&");
    let links: Vec<&str> = text
        .match_indices("https://")
        .map(|(start, _)| {
            let link = &text[start..];
            let end = link
                .find(|c: char| c.is_whitespace() || c.is_control() || "\"'<>\\`".contains(c))
                .unwrap_or(link.len());
            link[..end].trim_end_matches(['.', ',', ';', ':', ')', ']', '}'])
        })
        .filter(|link| is_google(link))
        .collect();
    links
        .iter()
        .find(|link| link.starts_with("https://accounts.google.com/") || link.contains("appeal"))
        .or(links.first())
        .map(|link| (*link).to_owned())
}

fn is_google(link: &str) -> bool {
    url::Url::parse(link).is_ok_and(|url| {
        let host = url.host_str().unwrap_or_default();
        url.scheme() == "https"
            && url.username().is_empty()
            && url.port().is_none()
            && (host == "google.com"
                || host.ends_with(".google.com")
                || host.ends_with(".google")
                || ["forms.gle", "goo.gle", "g.co"].contains(&host))
    })
}

/// People paste error details into public issues, so anything that could be a
/// sign-in or an email address is replaced. Hiding too much is fine here.
pub fn hide_private(line: &str) -> String {
    let line = &hide_user(line);
    let mut shown = String::new();
    let mut hide_next = false;
    for word in line.split_whitespace() {
        // Splits "key=value", JSON and quoted text, and keeps the separators.
        let mut rest = word;
        if !shown.is_empty() {
            shown.push(' ');
        }
        if let Some(start) = word.find("://") {
            // Keep where it was going, but none of the parameters.
            let scheme = word[..start].rfind(|c: char| !c.is_ascii_alphanumeric());
            let from = scheme.map_or(0, |i| i + 1);
            let end = word.find(['?', '#']).unwrap_or(word.len());
            shown.push_str(&word[..from]);
            shown.push_str(&hide_parts(&word[from..end], &mut hide_next));
            if end < word.len() {
                shown.push_str("?…");
            }
            hide_next = false;
            continue;
        }
        while !rest.is_empty() {
            let end = rest.find(is_separator).unwrap_or(rest.len());
            shown.push_str(&hide_part(&rest[..end], &mut hide_next));
            // "name=value" and "name":"value" without a space are always
            // hidden, whatever the value looks like.
            let joined = rest[end..].starts_with(['=', ':', '"']);
            if hide_next && joined && end < rest.len() {
                let value = rest[end..].find(|c| !is_separator(c));
                if let Some(value) = value.map(|i| end + i) {
                    let stop = rest[value..]
                        .find([',', ';', '&', '"', '\'', '}', ')'])
                        .map_or(rest.len(), |i| value + i);
                    shown.push_str(&rest[end..value]);
                    shown.push_str("[hidden]");
                    hide_next = false;
                    rest = &rest[stop..];
                    continue;
                }
            }
            let after = rest[end..]
                .find(|c| !is_separator(c))
                .map_or(rest.len(), |i| end + i);
            shown.push_str(&rest[end..after]);
            rest = &rest[after..];
        }
    }
    shown
}

/// The folder below "Users" or "home" carries the user's name.
fn hide_user(line: &str) -> String {
    let lower = line.to_lowercase();
    // Lower case can be longer in some languages, and then the places don't match.
    if lower.len() != line.len() {
        return line.to_owned();
    }
    let slash = |c: char| c == '/' || c == '\\';
    let mut shown = String::new();
    let mut done = 0;
    for (start, _) in lower
        .match_indices("users")
        .chain(lower.match_indices("home"))
        .collect::<std::collections::BTreeMap<_, _>>()
    {
        let word = if lower[start..].starts_with("users") {
            5
        } else {
            4
        };
        let after = &line[start + word..];
        let gap = after.len() - after.trim_start_matches(slash).len();
        if start < done || gap == 0 || !line[..start].ends_with(slash) {
            continue;
        }
        let from = start + word + gap;
        // Names can contain spaces, so without another folder it ends with the line.
        let end = line[from..]
            .find(|c: char| slash(c) || "\"'<>|:;,".contains(c))
            .map_or(line.len(), |i| from + i);
        shown += &line[done..from];
        shown += "[user]";
        done = end;
    }
    shown + &line[done..]
}

fn is_separator(c: char) -> bool {
    "=:,;&\"'(){}[]<>".contains(c)
}

fn hide_parts(url: &str, hide_next: &mut bool) -> String {
    url.split('/')
        .map(|part| hide_part(part, hide_next))
        .collect::<Vec<_>>()
        .join("/")
}

fn hide_part(part: &str, hide_next: &mut bool) -> String {
    const SECRET_NAMES: &[&str] = &[
        "access_token",
        "refresh_token",
        "id_token",
        "client_secret",
        "code",
        "code_verifier",
        "code_challenge",
        "state",
        "password",
        "bearer",
        "basic",
    ];
    if part.is_empty() {
        return String::new();
    }
    let secret_name = SECRET_NAMES.contains(&part.to_ascii_lowercase().as_str());
    let hidden = std::mem::replace(hide_next, secret_name) && !secret_name;
    if part.contains('@') {
        return "[email]".into();
    }
    // Google's tokens and codes: long, or with a known start.
    let known = ["ya29.", "1//", "4/", "eyJ", "GOCSPX-"];
    let long = part.len() >= 32 && part.chars().any(|c| c.is_ascii_digit());
    if known.iter().any(|k| part.starts_with(k)) || long {
        return "[hidden]".into();
    }
    // "code: value" hides the value, but "code 403" and "code = Unknown" stay
    // readable because they help to find the cause.
    if hidden && part.len() >= 8 && part.chars().any(|c| c.is_ascii_digit()) {
        return "[hidden]".into();
    }
    part.to_owned()
}

/// The proxy of the account this home belongs to.
fn account_proxy(app: &Core, home: &Path) -> Vec<(&'static str, OsString)> {
    let store = app.store();
    let data = store.data();
    let known = data
        .accounts
        .iter()
        .find(|account| store.account_home(&account.id) == home);
    if let Some(account) = known {
        return proxy::environment(&account.proxy);
    }
    // One that is being added has its proxy from the first call on.
    let id = home.file_name().unwrap_or_default().to_string_lossy();
    let new = store.new_proxies.lock().unwrap();
    new.get(id.as_ref())
        .map(|proxy| proxy::environment(proxy))
        .unwrap_or_default()
}

struct Output {
    success: bool,
    stdout: Vec<u8>,
    text: String,
}

async fn run(app: &Core, home: &Path, args: &[&str], seconds: u64) -> Result<Output> {
    let binary = ready(app).await?;
    finish(command(app, &binary, home), args, seconds, |_| {}).await
}

/// Asks for something that agy knows without other programs, so it doesn't get to start
/// the account's MCP servers. `read` makes sense of the answer.
async fn ask<T>(
    app: &Core,
    home: &Path,
    args: &[&str],
    seconds: u64,
    read: impl Fn(&Output) -> Result<T>,
) -> Result<T> {
    let binary = ready(app).await?;
    let works = &app.store().agy_alone;
    let known = *works.lock().unwrap();
    if known != Some(false) {
        let command = for_account(app, home, alone::command(&binary));
        let output = finish(command, args, seconds, alone::started).await;
        match output.and_then(|output| read(&output)) {
            // Being alone may be the reason. Starting it as usual can tell.
            Err(problem) if known.is_none() && problem.code == "agy_failed" => {}
            answer => {
                if answer.is_ok() {
                    *works.lock().unwrap() = Some(true);
                }
                return answer;
            }
        }
    }
    let answer = read(&finish(command(app, &binary, home), args, seconds, |_| {}).await?);
    if answer.is_ok() {
        *works.lock().unwrap() = Some(false);
    }
    answer
}

async fn finish(
    mut command: Command,
    args: &[&str],
    seconds: u64,
    started: impl Fn(&Child),
) -> Result<Output> {
    let failed = |e| Problem::with("agy_failed", e);
    let child = command.args(args).spawn().map_err(failed)?;
    started(&child);
    let output = tokio::time::timeout(Duration::from_secs(seconds), child.wait_with_output())
        .await
        .map_err(|_| Problem::new("timeout"))?
        .map_err(failed)?;
    Ok(Output {
        success: output.status.success(),
        text: format!(
            "{}\n{}",
            String::from_utf8_lossy(&output.stdout),
            String::from_utf8_lossy(&output.stderr)
        ),
        stdout: output.stdout,
    })
}

/// The installed agy, or the reason it can't be used. An agy that was replaced
/// since the last look is checked again first.
pub async fn ready(app: &Core) -> Result<PathBuf> {
    let known = app.store().agy.lock().unwrap().clone();
    if known.is_none_or(|agy| agy.stamp != stamp(Path::new(&agy.path))) {
        detect(app).await;
        app.publish();
    }
    match app.store().agy.lock().unwrap().as_ref() {
        None => Err(Problem::new("agy_missing")),
        Some(AgyInfo {
            problem: Some(problem),
            ..
        }) => Err(problem.clone()),
        Some(agy) => Ok(PathBuf::from(&agy.path)),
    }
}

async fn check(path: &Path, version: &str) -> Option<Problem> {
    if parse_version(version).is_none_or(|v| v < MINIMUM) {
        return Some(Problem::with("agy_outdated", version));
    }
    let path = path.to_owned();
    match tokio::task::spawn_blocking(move || keeps_accounts_apart(&path)).await {
        Ok(Ok(true)) => None,
        Ok(Ok(false)) => Some(Problem::with("agy_shared", version)),
        Ok(Err(e)) => Some(Problem::with("agy_failed", e)),
        Err(e) => Some(Problem::with("agy_failed", e)),
    }
}

pub async fn detect(app: &Core) {
    app.store().detecting.store(true, Ordering::SeqCst);
    app.publish();
    let found = look(app).await;
    let state = app.store();
    *state.agy.lock().unwrap() = found;
    *state.agy_alone.lock().unwrap() = None;
    state.detecting.store(false, Ordering::SeqCst);
}

async fn look(app: &Core) -> Option<AgyInfo> {
    let (custom, real_home) = {
        let store = app.store();
        let custom = store.data().settings.agy_path.clone();
        (custom, store.real_home.clone())
    };
    let candidates = match custom {
        Some(path) => vec![PathBuf::from(path)],
        None => candidates(&real_home),
    };
    let mut found = None;
    for path in candidates.into_iter().filter(|p| p.is_file()) {
        // Taken first, so a change during the check is noticed next time.
        let stamp = stamp(&path);
        if let Some(version) = version(&path).await {
            found = Some(AgyInfo {
                path: path.to_string_lossy().into_owned(),
                problem: check(&path, &version).await,
                stamp,
                version,
            });
            break;
        }
    }
    found
}

/// Google's own install command for this system.
#[cfg(windows)]
fn installer() -> Command {
    let mut command = Command::new("powershell.exe");
    command.args([
        "-NoProfile",
        "-ExecutionPolicy",
        "Bypass",
        "-Command",
        "irm https://antigravity.google/cli/install.ps1 | iex",
    ]);
    command
}

#[cfg(not(windows))]
fn installer() -> Command {
    let mut command = Command::new("/bin/bash");
    command.args([
        "-c",
        "set -o pipefail; curl -fsSL https://antigravity.google/cli/install.sh | bash",
    ]);
    command
}

/// Installs agy, or updates the one that is there. Both are done by Google's
/// own tools, for the user and not for one account.
pub async fn install(app: &Core) -> Result<()> {
    let state = app.store();
    if state.installing.swap(true, Ordering::SeqCst) {
        return Ok(());
    }
    app.publish();
    let result = run_installer(app).await;
    state.installing.store(false, Ordering::SeqCst);
    detect(app).await;
    app.publish();
    result?;
    if state.agy.lock().unwrap().is_none() {
        return Err(Problem::new("install_failed"));
    }
    Ok(())
}

async fn run_installer(app: &Core) -> Result<()> {
    let known = app.store().agy.lock().unwrap().clone();
    let mut command = match known {
        Some(agy) => {
            let mut command = Command::new(agy.path);
            command.arg("update");
            command
        }
        None => {
            // A chosen file that is gone would hide the new installation.
            app.update(|data| {
                data.settings.agy_path = None;
                Ok(())
            })?;
            installer()
        }
    };
    command
        .env("NO_COLOR", "1")
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true);
    #[cfg(windows)]
    command.creation_flags(0x0800_0000);
    let output = tokio::time::timeout(INSTALL_TIME, command.output())
        .await
        .map_err(|_| Problem::new("install_failed"))?
        .map_err(|e| Problem::with("install_failed", e))?;
    if output.status.success() {
        return Ok(());
    }
    let text = format!(
        "{}\n{}",
        String::from_utf8_lossy(&output.stdout),
        String::from_utf8_lossy(&output.stderr)
    );
    // The reason comes before the lines PowerShell adds about its own script.
    let reason = text.lines().find(|line| {
        ["Fatal", "Error", "Security Halt"]
            .iter()
            .any(|w| line.contains(w))
    });
    let problem = classify(reason.unwrap_or(&text));
    Err(match problem.code.as_str() {
        "network" => problem,
        _ => Problem {
            code: "install_failed".into(),
            ..problem
        },
    })
}

/// The signed-in email, as reported by `agy login --status`.
pub async fn email(app: &Core, home: &Path) -> Result<String> {
    let output = run(app, home, &["login", "--status"], 30).await?;
    output
        .text
        .split_whitespace()
        .map(|word| word.trim_matches(|c: char| "<>().,;:".contains(c)))
        .find(|word| word.contains('@'))
        .filter(|_| output.success)
        .map(str::to_owned)
        .ok_or_else(|| classify(&output.text))
}

pub async fn quota(app: &Core, home: &Path) -> Result<Quota> {
    ask(app, home, &["usage", "--json"], 45, |output| {
        parse_quota(&output.stdout)
            .filter(|_| output.success)
            .ok_or_else(|| classify(&output.text))
    })
    .await
}

/// The account's plan. `agy usage` leaves it out, but agy's server for editors
/// (ACP) reports it when a client signs in. No message is sent to a model.
pub async fn plan(app: &Core, home: &Path) -> Option<Plan> {
    let binary = ready(app).await.ok()?;
    // The quota was asked for just before, so it is known whether this works.
    let limited = *app.store().agy_alone.lock().unwrap() == Some(true);
    let mut command = if limited {
        for_account(app, home, alone::command(&binary))
    } else {
        command(app, &binary, home)
    };
    let mut child = command
        .arg("acp")
        .stdin(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .ok()?;
    if limited {
        alone::started(&child);
    }
    let mut stdin = child.stdin.take()?;
    let mut lines = BufReader::new(child.stdout.take()?).lines();
    let ask = async {
        // This method reuses the saved sign-in. The account is signed in, as
        // its quota was just read, so agy doesn't open a browser here.
        stdin
            .write_all(
                concat!(
                    r#"{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":1,"clientCapabilities":{}}}"#,
                    "\n",
                    r#"{"jsonrpc":"2.0","id":2,"method":"authenticate","params":{"methodId":"oauth-personal"}}"#,
                    "\n"
                )
                .as_bytes(),
            )
            .await
            .ok()?;
        while let Some(line) = lines.next_line().await.ok()? {
            let Ok(reply) = serde_json::from_str::<Value>(&line) else {
                continue;
            };
            if reply["id"] == 2 {
                let tier = reply["result"]["_meta"]["antigravity"]["tier"].clone();
                return serde_json::from_value(tier).ok();
            }
        }
        None
    };
    let plan = tokio::time::timeout(Duration::from_secs(20), ask).await;
    // agy ends by itself once its input closes.
    drop(stdin);
    if tokio::time::timeout(Duration::from_secs(5), child.wait())
        .await
        .is_err()
    {
        let _ = child.kill().await;
    }
    plan.ok().flatten()
}

pub async fn stop_server(app: &Core, home: &Path) {
    let _ = run(app, home, &["server", "stop"], 15).await;
}

const DAY: u64 = 24 * 60 * 60;

/// What agy said about the models of an account.
#[derive(Serialize, Deserialize)]
struct Models {
    /// When it was asked, in seconds since 1970.
    at: u64,
    list: Vec<Model>,
}

impl Models {
    /// In the account's folder, so it goes away together with the account.
    const FILE: &str = "models.json";

    /// Nothing when the list is older than this many seconds.
    fn saved(home: &Path, age: u64) -> Option<Vec<Model>> {
        let text = fs::read(home.join(Self::FILE)).ok()?;
        let known: Self = serde_json::from_slice(&text).ok()?;
        // A time to come was saved while the clock was wrong.
        (now().checked_sub(known.at)? < age).then_some(known.list)
    }

    fn save(home: &Path, list: &[Model]) -> io::Result<()> {
        let known = Self {
            at: now(),
            list: list.to_vec(),
        };
        let part = home.join("models.json.tmp");
        fs::write(&part, serde_json::to_vec(&known)?)?;
        fs::rename(part, home.join(Self::FILE))
    }
}

/// Another plan or another Google account can have other models.
pub fn forget_models(home: &Path) {
    let _ = fs::remove_file(home.join(Models::FILE));
}

/// Whether the account can use the model with this id. Models seldom go away, so a list of
/// the last days is enough for a yes, and nobody has to wait for agy.
pub async fn has_model(app: &Core, home: &Path, id: &str) -> bool {
    let has = |list: Vec<Model>| list.iter().any(|model| model.id == id);
    Models::saved(home, 7 * DAY).is_some_and(has) || models(app, home).await.is_ok_and(has)
}

/// The models this account can use. Asked at most once a day, because it takes about ten
/// seconds.
pub async fn models(app: &Core, home: &Path) -> Result<Vec<Model>> {
    if let Some(known) = Models::saved(home, DAY) {
        return Ok(known);
    }
    let models = ask(app, home, &["models"], 60, |output| {
        let models: Vec<Model> = String::from_utf8_lossy(&output.stdout)
            .lines()
            // Other lines tell what agy is doing.
            .filter_map(|line| line.split_once('\t'))
            .map(|(id, name)| Model {
                id: id.trim().to_owned(),
                name: name.trim().to_owned(),
            })
            .filter(|model| valid_model(&model.id) && !model.name.is_empty())
            .collect();
        if !output.success || models.is_empty() {
            return Err(classify(&output.text));
        }
        Ok(models)
    })
    .await?;
    // Neither is a reason to do without the list.
    let _ = Models::save(home, &models);
    let _ = rename(app, &models);
    Ok(models)
}

/// Gives the models of projects the names that Google uses now.
fn rename(app: &Core, models: &[Model]) -> Result<()> {
    let new = |project: &Project| {
        let old = project.model.as_ref()?;
        let same = |m: &&Model| m.id == old.id && m.name != old.name;
        models.iter().find(same).cloned()
    };
    if !app.store().data().projects.iter().any(|p| new(p).is_some()) {
        return Ok(());
    }
    app.update(|data| {
        for project in &mut data.projects {
            if let Some(model) = new(project) {
                project.model = Some(model);
            }
        }
        Ok(())
    })
}

/// AI credits left. agy answers this by itself: no model is asked, and no
/// conversation is left behind. Returns `Ok(None)` when the plan reports no credit
/// information, and `Err` when the value couldn't be read.
pub async fn credits(app: &Core, home: &Path) -> Result<Option<f64>> {
    let args = ["--print", "/credits", "--output-format", "json"];
    ask(app, home, &args, 40, |output| {
        let reply: Value =
            serde_json::from_slice(&output.stdout).map_err(|_| classify(&output.text))?;
        if reply["status"] == "SUCCESS" && reply["command"]["name"] == "credits" {
            return reply["command"]["data"]["remaining_credits"]
                .as_f64()
                .filter(|v| v.is_finite() && *v >= 0.0)
                .map(Some)
                .ok_or_else(|| Problem::new("agy_failed"));
        }
        if output.text.contains("no credit information") {
            return Ok(None);
        }
        Err(classify(&output.text))
    })
    .await
}

#[derive(Deserialize)]
struct Plugin {
    name: String,
    enabled: bool,
    #[serde(default)]
    path: String,
}

async fn list_plugins(app: &Core, home: &Path) -> Result<Vec<Plugin>> {
    let output = run(app, home, &["plugin", "list", "--json"], 60).await?;
    serde_json::from_slice(&output.stdout).map_err(|_| classify(&output.text))
}

/// The name of each plugin, its folder, and whether it is on.
pub async fn plugin_folders(app: &Core, home: &Path) -> Result<Vec<(String, PathBuf, bool)>> {
    Ok(list_plugins(app, home)
        .await?
        .into_iter()
        .map(|plugin| (plugin.name, plugin.path.into(), plugin.enabled))
        .collect())
}

pub async fn plugins(app: &Core, home: &Path) -> Result<Vec<Extra>> {
    Ok(list_plugins(app, home)
        .await?
        .into_iter()
        .map(|plugin| Extra {
            shared: !Path::new(&plugin.path).starts_with(home),
            name: plugin.name,
            on: plugin.enabled,
        })
        .collect())
}

/// Turns one of the account's plugins or MCP servers on or off, with agy's own
/// command.
pub async fn turn(app: &Core, home: &Path, kind: &str, name: &str, on: bool) -> Result<()> {
    let action = if on { "enable" } else { "disable" };
    let output = run(app, home, &[kind, action, name], 60).await?;
    if output.success {
        Ok(())
    } else {
        Err(classify(&output.text))
    }
}

/// Installs a plugin from a folder or a Git address, with agy's own command. One of the
/// same name is replaced, which is also how a plugin is updated.
pub async fn install_plugin(app: &Core, home: &Path, source: &str) -> Result<()> {
    let source = source.trim();
    if !is_plugin_source(source) {
        return Err(Problem::new("plugin_source"));
    }
    // Cloning a large repository takes a while.
    let output = run(app, home, &["plugin", "install", source], 300).await?;
    if output.success {
        return Ok(());
    }
    let problem = classify(&output.text);
    // A missing plugin or repository isn't a problem of agy itself.
    Err(if problem.code == "agy_failed" {
        Problem {
            code: "plugin_failed".into(),
            ..problem
        }
    } else {
        problem
    })
}

/// It becomes part of a command, and Git would run programs for some kinds of address.
fn is_plugin_source(source: &str) -> bool {
    let address = source.strip_prefix("https://").is_some_and(|rest| {
        !rest.is_empty() && !rest.contains(|c: char| c.is_whitespace() || c.is_control())
    });
    address || (Path::new(source).is_absolute() && Path::new(source).is_dir())
}

pub async fn remove_plugin(app: &Core, home: &Path, name: &str) -> Result<()> {
    let output = run(app, home, &["plugin", "uninstall", name], 60).await?;
    if output.success {
        Ok(())
    } else {
        Err(classify(&output.text))
    }
}

pub async fn conversations(app: &Core, home: &Path) -> Result<Vec<Conversation>> {
    let output = run(app, home, &["conversations", "list", "--limit", "0"], 60).await?;
    if !output.success {
        return Err(classify(&output.text));
    }
    // The title comes last and may contain anything, so the columns before it are
    // taken off one by one: ID, size, unit, date, time, status.
    Ok(String::from_utf8_lossy(&output.stdout)
        .lines()
        .filter_map(|line| {
            let mut rest = line;
            let mut next = || {
                let text = rest.trim_start();
                let end = text.find(char::is_whitespace).unwrap_or(text.len());
                rest = &text[end..];
                &text[..end]
            };
            let id = uuid::Uuid::parse_str(next()).ok()?.to_string();
            let (amount, unit, day) = (next(), next(), next());
            next();
            let status = next();
            let scale = match unit {
                "B" => 1.0,
                "KB" => 1024.0,
                "MB" => 1024.0 * 1024.0,
                "GB" => 1024.0 * 1024.0 * 1024.0,
                _ => return None,
            };
            Some(Conversation {
                original: original(home, &id).map(|file| size(&file)),
                id,
                size: format!("{amount} {unit}"),
                bytes: amount.parse::<f64>().ok()? * scale,
                day: day.to_owned(),
                open: status != "idle",
                title: rest.trim().to_owned(),
            })
        })
        .collect())
}

/// Deletes exactly these conversations, with agy's own command.
pub async fn delete_conversations(app: &Core, home: &Path, ids: &[String]) -> Result<()> {
    let all = leftovers::with_helpers(&home.join(crate::switch::DATA), ids);
    // Before anything is gone. Without the numbers nothing is deleted.
    usage::keep(home, &all).map_err(|e| Problem::with("leftovers_failed", e))?;
    // A command line has room for only so many.
    for ids in ids.chunks(100) {
        let mut args = vec!["conversations", "clean", "--yes"];
        args.extend(ids.iter().map(String::as_str));
        let output = run(app, home, &args, 120).await?;
        if !output.success {
            return Err(classify(&output.text));
        }
    }
    // agy only deletes its database.
    leftovers::remove(home, &all)
}

/// Where agy keeps a conversation as it was before it was shrunk.
fn original(home: &Path, id: &str) -> Option<PathBuf> {
    let file = home
        .join(crate::switch::DATA)
        .join("conversations_precompact")
        .join(format!("{id}.db"));
    file.is_file().then_some(file)
}

/// Recent messages can still be in a second file.
fn parts(file: &Path) -> impl Iterator<Item = std::fs::Metadata> {
    [file.to_owned(), file.with_extension("db-wal")]
        .into_iter()
        .filter_map(|part| std::fs::metadata(part).ok())
}

fn size(file: &Path) -> u64 {
    parts(file).map(|part| part.len()).sum()
}

/// Has agy save these conversations in less space. It keeps the originals, and leaves out
/// those without anything to gain and those of the last ten minutes.
pub async fn shrink(app: &Core, home: &Path, ids: &[String]) -> Result<Shrunk> {
    let mut shrunk = Shrunk { count: 0, freed: 0 };
    let mut problem = None;
    // One by one: a problem with one doesn't keep the others, and none takes too long.
    for id in ids.iter().filter(|id| original(home, id).is_none()) {
        let file = crate::switch::file(home, id);
        let before = size(&file);
        let args = ["conversations", "compact", "--yes", id];
        match run(app, home, &args, 600).await {
            Ok(output) if output.success => {}
            Ok(output) => problem = Some(classify(&output.text)),
            Err(other) => problem = Some(other),
        }
        if original(home, id).is_some() {
            shrunk.count += 1;
            shrunk.freed += before.saturating_sub(size(&file));
        }
    }
    match problem {
        Some(problem) if shrunk.count == 0 => Err(problem),
        _ => Ok(shrunk),
    }
}

/// Puts a conversation back as it was before it was shrunk.
pub async fn unshrink(app: &Core, home: &Path, id: &str) -> Result<()> {
    let old = original(home, id).ok_or_else(|| Problem::new("original_gone"))?;
    let changed = |file: &Path| parts(file).filter_map(|part| part.modified().ok()).max();
    // agy would throw away what was said since, without a word. A shrunk conversation
    // has the time of its original until somebody goes on with it.
    if changed(&crate::switch::file(home, id)) > changed(&old) {
        return Err(Problem::new("original_older"));
    }
    let args = ["conversations", "compact", "--undo", "--yes", id];
    let output = run(app, home, &args, 120).await?;
    if output.success {
        Ok(())
    } else {
        Err(classify(&output.text))
    }
}

pub async fn delete_originals(app: &Core, home: &Path) -> Result<()> {
    let args = ["conversations", "compact", "--delete-backups", "--yes"];
    let output = run(app, home, &args, 120).await?;
    if output.success {
        Ok(())
    } else {
        Err(classify(&output.text))
    }
}

/// Whether some agy has this conversation open, from agy's own list.
pub async fn is_open(app: &Core, home: &Path, conversation: &str) -> Result<bool> {
    conversations(app, home)
        .await?
        .iter()
        .find(|c| c.id == conversation)
        .map(|c| c.open)
        .ok_or_else(|| Problem::new("agy_failed"))
}
