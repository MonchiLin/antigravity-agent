//! Looks whether an account has everything it needs, only on this computer. Asks
//! neither Google nor a model.

use std::net::ToSocketAddrs;
use std::path::Path;
use std::time::Duration;

use serde::Serialize;
use tauri::AppHandle;

use crate::model::{Account, Result};
use crate::store::store;
use crate::{accounts, agy, desktop, git};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum State {
    Good,
    /// Works, but something about it is worth knowing.
    Notice,
    Bad,
}

/// One thing that was looked at. The interface has the words for it.
#[derive(Debug, Serialize)]
pub struct Check {
    pub id: &'static str,
    pub state: State,
    /// A name, a path or a number that belongs to it.
    pub detail: Option<String>,
}

fn check(id: &'static str, good: bool, bad: State, detail: Option<String>) -> Check {
    Check {
        id,
        state: if good { State::Good } else { bad },
        detail,
    }
}

pub async fn look(app: &AppHandle, id: &str) -> Result<Vec<Check>> {
    let account = accounts::find(app, id)?;
    let (home, real_home, app_path) = {
        let store = store(app);
        let app_path = store.data().settings.app_path.clone();
        (store.account_home(id), store.real_home.clone(), app_path)
    };
    let version = store(app)
        .agy
        .lock()
        .unwrap()
        .as_ref()
        .map(|a| a.version.clone());
    let agy = check("agy", agy::ready(app).await.is_ok(), State::Bad, version);
    let mut all = tauri::async_runtime::spawn_blocking(move || {
        local(&account, &home, &real_home, app_path.as_deref())
    })
    .await
    .unwrap_or_default();
    all.insert(0, agy);
    Ok(all)
}

fn local(account: &Account, home: &Path, real_home: &Path, app_path: Option<&str>) -> Vec<Check> {
    let mut all = vec![
        check("signIn", signed_in(home, account), State::Bad, None),
        check("folder", writable(home), State::Bad, None),
    ];
    if desktop::find(app_path, real_home).is_some() {
        // The first time the app is opened it gets a copy of agy's sign-in.
        all.push(check("app", true, State::Good, None));
    } else {
        all.push(check("app", false, State::Notice, None));
    }
    if !account.proxy.is_empty() {
        let (good, place) = reachable(&account.proxy);
        all.push(check("proxy", good, State::Bad, place));
    }
    if account.share_ssh {
        // The link leads to the user's own folder, which can be gone.
        let linked = home.join(".ssh").is_dir();
        all.push(check("ssh", linked, State::Bad, None));
    }
    if let Some(key) = &account.ssh_key {
        let good = Path::new(key).is_file();
        all.push(check("sshKey", good, State::Bad, Some(key.clone())));
    }
    if !account.git_name.is_empty() || !account.git_email.is_empty() || account.ssh_key.is_some() {
        let good = git::environment(home, real_home, account).is_ok();
        all.push(check("git", good, State::Bad, None));
    }
    let missing: Vec<&str> = account
        .folders
        .iter()
        .filter(|folder| crate::remote::place(folder).is_none() && !Path::new(folder).is_dir())
        .map(String::as_str)
        .collect();
    if !account.folders.is_empty() {
        let detail = missing.first().map(|folder| (*folder).to_owned());
        all.push(check("folders", missing.is_empty(), State::Notice, detail));
    }
    all
}

/// Only whether the file is there. What is in it is nobody's business here.
fn signed_in(home: &Path, account: &Account) -> bool {
    let saved = std::fs::read_dir(home.join(".gemini/antigravity-cli"))
        .into_iter()
        .flatten()
        .flatten()
        .any(|entry| {
            entry.file_name().to_string_lossy().contains("oauth-token")
                && entry.metadata().is_ok_and(|m| m.len() > 0)
        });
    saved
        && account
            .problem
            .as_ref()
            .is_none_or(|p| p.code != "signed_out")
}

fn writable(folder: &Path) -> bool {
    let file = folder.join(".antigravity-agent-check");
    let written = std::fs::write(&file, b"").is_ok();
    // Nothing is left behind.
    written && std::fs::remove_file(&file).is_ok()
}

/// Whether something answers at the proxy's address, and which one that is, without the
/// name and password it may contain.
fn reachable(proxy: &str) -> (bool, Option<String>) {
    const PATIENCE: Duration = Duration::from_secs(3);
    let Ok(url) = tauri::Url::parse(proxy) else {
        return (false, None);
    };
    let (Some(host), Some(port)) = (
        url.host_str(),
        url.port_or_known_default()
            .or_else(|| url.scheme().starts_with("socks").then_some(1080)),
    ) else {
        return (false, None);
    };
    let host = host.trim_matches(['[', ']']);
    let good = (host, port)
        .to_socket_addrs()
        .into_iter()
        .flatten()
        .any(|address| std::net::TcpStream::connect_timeout(&address, PATIENCE).is_ok());
    (good, Some(format!("{host}:{port}")))
}
