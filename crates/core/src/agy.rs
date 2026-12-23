//! How agy is started for one account, and what its answers mean.

use std::ffi::OsString;
use std::fs;
use std::io::{self, Read};
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::time::{Duration, SystemTime};

use serde::{Deserialize, Serialize};
use tokio::process::Command;

use crate::model::{now, Problem, Quota, QuotaBucket, QuotaGroup};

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

pub fn command(binary: &Path, home: &Path, real_home: &Path) -> Command {
    let mut command = Command::new(binary);
    command
        .current_dir(home)
        .envs(environment(home, real_home, false))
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
        .map(|group| QuotaGroup {
            name: group.name,
            buckets: group
                .buckets
                .into_iter()
                .filter(|b| !b.disabled)
                .filter_map(|b| {
                    Some(QuotaBucket {
                        remaining: b.remaining_fraction?.clamp(0.0, 1.0),
                        id: b.id,
                        name: b.name,
                        window: b.window,
                        resets_at: b.reset_time,
                        runs_out: None,
                        pace: None,
                    })
                })
                .collect(),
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
        "not signed in",
        "please sign in",
        "invalid_grant",
        "not logged in",
        "authentication required",
    ]) {
        "signed_out"
    } else if has(&[
        "proxyconnect",
        "socks connect",
        "proxy authentication required",
    ]) {
        "proxy"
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
