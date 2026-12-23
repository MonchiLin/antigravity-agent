//! Runs the official `agy` binary inside an account's own home directory.
//!
//! agy reads and writes its sign-in there by itself. Only `local` handles a
//! credential, when the user copies an existing sign-in.

pub use antigravity_agent_core::agy::*;
use std::ffi::OsString;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::atomic::Ordering;
use std::time::Duration;

use serde::Deserialize;
use serde_json::Value;
use tauri::AppHandle;
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
use tokio::process::Command;

use crate::model::{now, AgyInfo, Model, Plan, Problem, Quota, Result};
use crate::proxy;
use crate::share::Extra;
use crate::store::{publish, store, update};

/// The proxy of the account this home belongs to.
pub fn account_proxy(app: &AppHandle, home: &Path) -> Vec<(&'static str, OsString)> {
    let store = store(app);
    let data = store.data();
    data.accounts
        .iter()
        .find(|account| store.account_home(&account.id) == home)
        .map(|account| proxy::environment(&account.proxy))
        .unwrap_or_default()
}

struct Output {
    success: bool,
    stdout: Vec<u8>,
    text: String,
}

async fn run(app: &AppHandle, home: &Path, args: &[&str], seconds: u64) -> Result<Output> {
    let binary = ready(app).await?;
    let mut command = command(&binary, home, &store(app).real_home);
    command.envs(account_proxy(app, home));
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

/// The installed agy, or the reason it can't be used. An agy that was replaced
/// since the last look is checked again first.
pub async fn ready(app: &AppHandle) -> Result<PathBuf> {
    let known = store(app).agy.lock().unwrap().clone();
    if known.is_none_or(|agy| agy.stamp != stamp(Path::new(&agy.path))) {
        detect(app).await;
        publish(app);
    }
    match store(app).agy.lock().unwrap().as_ref() {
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
    match tauri::async_runtime::spawn_blocking(move || keeps_accounts_apart(&path)).await {
        Ok(Ok(true)) => None,
        Ok(Ok(false)) => Some(Problem::with("agy_shared", version)),
        Ok(Err(e)) => Some(Problem::with("agy_failed", e)),
        Err(e) => Some(Problem::with("agy_failed", e)),
    }
}

pub async fn detect(app: &AppHandle) {
    store(app).detecting.store(true, Ordering::SeqCst);
    publish(app);
    let found = look(app).await;
    let state = store(app);
    *state.agy.lock().unwrap() = found;
    state.detecting.store(false, Ordering::SeqCst);
}

async fn look(app: &AppHandle) -> Option<AgyInfo> {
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
pub async fn install(app: &AppHandle) -> Result<()> {
    let state = store(app);
    if state.installing.swap(true, Ordering::SeqCst) {
        return Ok(());
    }
    publish(app);
    let result = run_installer(app).await;
    state.installing.store(false, Ordering::SeqCst);
    detect(app).await;
    publish(app);
    result?;
    if state.agy.lock().unwrap().is_none() {
        return Err(Problem::new("install_failed"));
    }
    Ok(())
}

async fn run_installer(app: &AppHandle) -> Result<()> {
    let known = store(app).agy.lock().unwrap().clone();
    let mut command = match known {
        Some(agy) => {
            let mut command = Command::new(agy.path);
            command.arg("update");
            command
        }
        None => {
            // A chosen file that is gone would hide the new installation.
            update(app, |data| {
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

/// The account's plan. `agy usage` leaves it out, but agy's server for editors
/// (ACP) reports it when a client signs in. No message is sent to a model.
pub async fn plan(app: &AppHandle, home: &Path) -> Option<Plan> {
    let binary = ready(app).await.ok()?;
    let mut child = command(&binary, home, &store(app).real_home)
        .arg("acp")
        .stdin(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .ok()?;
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

pub async fn stop_server(app: &AppHandle, home: &Path) {
    let _ = run(app, home, &["server", "stop"], 15).await;
}

/// The models this account can use. Asked at most once a day, because it takes a
/// few seconds.
pub async fn models(app: &AppHandle, id: &str, home: &Path) -> Result<Vec<Model>> {
    const DAY: u64 = 24 * 60 * 60;
    let known = store(app).models.lock().unwrap().get(id).cloned();
    if let Some((at, models)) = known {
        if now().saturating_sub(at) < DAY {
            return Ok(models);
        }
    }
    let output = run(app, home, &["models"], 60).await?;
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
    store(app)
        .models
        .lock()
        .unwrap()
        .insert(id.to_owned(), (now(), models.clone()));
    Ok(models)
}

/// AI credits left. agy answers this by itself: no model is asked, and no
/// conversation is left behind. An error also means that the account has none.
pub async fn credits(app: &AppHandle, home: &Path) -> Result<Option<f64>> {
    let output = run(
        app,
        home,
        &["--print", "/credits", "--output-format", "json"],
        40,
    )
    .await?;
    let reply: Value =
        serde_json::from_slice(&output.stdout).map_err(|_| classify(&output.text))?;
    if reply["status"] == "SUCCESS" && reply["command"]["name"] == "credits" {
        return Ok(reply["command"]["data"]["remaining_credits"].as_f64());
    }
    if output.text.contains("no credit information") {
        return Ok(None);
    }
    Err(classify(&output.text))
}

pub async fn plugins(app: &AppHandle, home: &Path) -> Result<Vec<Extra>> {
    #[derive(Deserialize)]
    struct Plugin {
        name: String,
        enabled: bool,
        #[serde(default)]
        path: String,
    }
    let output = run(app, home, &["plugin", "list", "--json"], 60).await?;
    let plugins: Vec<Plugin> =
        serde_json::from_slice(&output.stdout).map_err(|_| classify(&output.text))?;
    Ok(plugins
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
pub async fn turn(app: &AppHandle, home: &Path, kind: &str, name: &str, on: bool) -> Result<()> {
    let action = if on { "enable" } else { "disable" };
    let output = run(app, home, &[kind, action, name], 60).await?;
    if output.success {
        Ok(())
    } else {
        Err(classify(&output.text))
    }
}

pub async fn conversations(app: &AppHandle, home: &Path) -> Result<Vec<Conversation>> {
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
pub async fn delete_conversations(app: &AppHandle, home: &Path, ids: &[String]) -> Result<()> {
    // A command line has room for only so many.
    for ids in ids.chunks(100) {
        let mut args = vec!["conversations", "clean", "--yes"];
        args.extend(ids.iter().map(String::as_str));
        let output = run(app, home, &args, 120).await?;
        if !output.success {
            return Err(classify(&output.text));
        }
    }
    Ok(())
}

/// Whether some agy has this conversation open, from agy's own list.
pub async fn is_open(app: &AppHandle, home: &Path, conversation: &str) -> Result<bool> {
    conversations(app, home)
        .await?
        .iter()
        .find(|c| c.id == conversation)
        .map(|c| c.open)
        .ok_or_else(|| Problem::new("agy_failed"))
}
