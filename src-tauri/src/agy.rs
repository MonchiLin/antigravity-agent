//! Runs the official `agy` binary inside an account's own home directory.
//!
//! agy reads and writes its sign-in there by itself. Only `local` handles a
//! credential, when the user copies an existing sign-in.

use std::ffi::OsString;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::time::Duration;

use serde::Deserialize;
use tauri::AppHandle;
use tokio::process::Command;

use crate::model::{now, AgyInfo, Problem, Quota, QuotaBucket, QuotaGroup, Result};
use crate::store::store;

/// First version with `login --no-browser` and `usage --json` as used here.
const MINIMUM: (u32, u32, u32) = (1, 5, 28);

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
        // Without this agy uses the system credential store, which every
        // account on this computer shares.
        ("AGY_CLI_FORCE_FILE_TOKEN_STORAGE", "true".into()),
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

struct Output {
    success: bool,
    stdout: Vec<u8>,
    text: String,
}

async fn run(app: &AppHandle, home: &Path, args: &[&str], seconds: u64) -> Result<Output> {
    let binary = binary(app)?;
    let mut command = command(&binary, home, &store(app).real_home);
    command.args(args);
    let output = tokio::time::timeout(Duration::from_secs(seconds), command.output())
        .await
        .map_err(|_| Problem::new("timeout"))?
        .map_err(|e| Problem::with("agy_failed", e))?;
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

/// The installed agy, or the reason it can't be used.
pub fn binary(app: &AppHandle) -> Result<PathBuf> {
    match store(app).agy.lock().unwrap().as_ref() {
        None => Err(Problem::new("agy_missing")),
        Some(agy) if !agy.supported => Err(Problem::with("agy_outdated", &agy.version)),
        Some(agy) => Ok(PathBuf::from(&agy.path)),
    }
}

pub async fn detect(app: &AppHandle) {
    let (custom, real_home) = {
        let store = store(app);
        let custom = store.data().settings.agy_path.clone();
        (custom, store.real_home.clone())
    };
    let candidates = match custom {
        Some(path) => vec![PathBuf::from(path)],
        None => candidates(&real_home),
    };
    let mut found = None;
    for path in candidates.into_iter().filter(|p| p.is_file()) {
        if let Some(version) = version(&path).await {
            found = Some(AgyInfo {
                path: path.to_string_lossy().into_owned(),
                supported: parse_version(&version).is_some_and(|v| v >= MINIMUM),
                version,
            });
            break;
        }
    }
    *store(app).agy.lock().unwrap() = found;
}

fn candidates(real_home: &Path) -> Vec<PathBuf> {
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

async fn version(binary: &Path) -> Option<String> {
    let mut command = Command::new(binary);
    command
        .arg("--version")
        .env("AGY_CLI_DISABLE_AUTO_UPDATE", "true")
        .stdin(Stdio::null())
        .kill_on_drop(true);
    #[cfg(windows)]
    command.creation_flags(0x0800_0000);
    let output = tokio::time::timeout(Duration::from_secs(15), command.output())
        .await
        .ok()?
        .ok()?;
    let text = String::from_utf8_lossy(&output.stdout).into_owned();
    text.split_whitespace()
        .map(|word| word.trim_start_matches('v'))
        .find(|word| parse_version(word).is_some())
        .map(str::to_owned)
}

fn parse_version(text: &str) -> Option<(u32, u32, u32)> {
    let mut parts = text.split(['-', '+']).next()?.split('.');
    let version = (
        parts.next()?.parse().ok()?,
        parts.next()?.parse().ok()?,
        parts.next()?.parse().ok()?,
    );
    parts.next().is_none().then_some(version)
}

/// The signed-in email, as reported by `agy login --status`.
pub async fn email(app: &AppHandle, home: &Path) -> Result<String> {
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

pub async fn quota(app: &AppHandle, home: &Path) -> Result<Quota> {
    let output = run(app, home, &["usage", "--json"], 45).await?;
    if !output.success {
        return Err(classify(&output.text));
    }
    parse_quota(&output.stdout).ok_or_else(|| classify(&output.text))
}

fn parse_quota(json: &[u8]) -> Option<Quota> {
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

pub async fn stop_server(app: &AppHandle, home: &Path) {
    let _ = run(app, home, &["server", "stop"], 15).await;
}

/// Turn agy's messages into something the interface can explain.
pub fn classify(text: &str) -> Problem {
    let lower = text.to_lowercase();
    let has = |needles: &[&str]| needles.iter().any(|n| lower.contains(n));
    let code = if has(&["terms of service violation", "tos_violation"]) {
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
        "dial tcp",
        "no such host",
        "deadline exceeded",
        "connection refused",
        "proxyconnect",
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
        .map(|line| line.chars().take(400).collect());
    Problem {
        code: code.into(),
        detail,
    }
}
