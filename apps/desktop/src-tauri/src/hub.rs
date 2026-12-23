//! Asks an account's running Antigravity app which Google account it uses.
//!
//! The app writes the address of its local service into the account's own home,
//! so the answer can't come from another account or from the user's own app.
//! The reply holds the email address but no sign-in.

use std::fs;
use std::io::{Read, Write};
use std::net::{Ipv4Addr, SocketAddrV4, TcpStream};
use std::path::{Path, PathBuf};
use std::time::Duration;

use serde::{Deserialize, Serialize};
use tauri::AppHandle;

use crate::desktop;
use crate::store::{publish, store};

const STATUS: &str = "/exa.language_server_pb.LanguageServerService/GetUserStatus";
const MAX_REPLY: u64 = 4 * 1024 * 1024;

/// What is known about the account an open app is signed in to.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase", tag = "kind")]
pub enum AppAccount {
    Checking,
    Match,
    /// Signed in to another Google account than expected.
    Different {
        email: String,
    },
    /// The app didn't say which account it uses.
    Unknown,
    /// The app failed soon after it was opened.
    Stopped,
}

impl AppAccount {
    /// For reports, which must not contain the address.
    pub fn code(&self) -> &'static str {
        match self {
            Self::Checking => "checking",
            Self::Match => "match",
            Self::Different { .. } => "different account",
            Self::Unknown => "unknown account",
            Self::Stopped => "stopped",
        }
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Hub {
    http_port: u16,
    csrf_token: String,
}

/// Checks in the background, because the app needs a while to start.
pub fn check(app: &AppHandle, id: &str, home: PathBuf) {
    let (app, id) = (app.clone(), id.to_owned());
    set(&app, &id, AppAccount::Checking);
    std::thread::spawn(move || {
        for _ in 0..30 {
            std::thread::sleep(Duration::from_secs(2));
            // Signing in inside the app can take longer than starting it.
            if let Some(email) = signed_in_email(&home) {
                let expected = {
                    let store = store(&app);
                    let data = store.data();
                    let Some(account) = data.accounts.iter().find(|a| a.id == id) else {
                        return;
                    };
                    account.email.clone()
                };
                let result = match expected {
                    Some(e) if e.eq_ignore_ascii_case(&email) => AppAccount::Match,
                    _ => AppAccount::Different { email },
                };
                return set(&app, &id, result);
            }
        }
        if desktop::is_running(&home) {
            set(&app, &id, AppAccount::Unknown);
        } else {
            // Closed again before it could be asked.
            let store = store(&app);
            let mut known = store.app_accounts.lock().unwrap();
            if known.get(&id) == Some(&AppAccount::Checking) {
                known.remove(&id);
                drop(known);
                publish(&app);
            }
        }
    });
}

pub fn stopped(app: &AppHandle, id: &str) {
    set(app, id, AppAccount::Stopped);
}

fn set(app: &AppHandle, id: &str, value: AppAccount) {
    store(app)
        .app_accounts
        .lock()
        .unwrap()
        .insert(id.to_owned(), value);
    publish(app);
}

fn signed_in_email(home: &Path) -> Option<String> {
    let entries = fs::read_dir(home.join(".gemini/antigravity/daemon")).ok()?;
    entries
        .flatten()
        .filter(|entry| {
            let name = entry.file_name();
            let name = name.to_string_lossy();
            name.starts_with("hub_") && name.ends_with(".json")
        })
        .find_map(|entry| {
            let hub: Hub = serde_json::from_slice(&fs::read(entry.path()).ok()?).ok()?;
            ask(&hub)
        })
}

/// Files from earlier runs may name a port that another program uses by now.
/// Only the service that wrote the file accepts its token, so a wrong one just
/// doesn't answer with an account.
fn ask(hub: &Hub) -> Option<String> {
    #[derive(Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct Reply {
        user_status: Status,
    }
    #[derive(Deserialize)]
    struct Status {
        #[serde(default)]
        email: String,
    }

    // The value goes into a header, so it must not be able to add another one.
    if hub.csrf_token.is_empty() || !hub.csrf_token.chars().all(|c| c.is_ascii_graphic()) {
        return None;
    }
    let address = SocketAddrV4::new(Ipv4Addr::LOCALHOST, hub.http_port);
    let mut stream = TcpStream::connect_timeout(&address.into(), Duration::from_secs(2)).ok()?;
    stream.set_read_timeout(Some(Duration::from_secs(5))).ok()?;
    stream
        .set_write_timeout(Some(Duration::from_secs(5)))
        .ok()?;
    // HTTP/1.0 keeps the reply in one piece that ends with the connection.
    write!(
        stream,
        "POST {STATUS} HTTP/1.0\r\nHost: 127.0.0.1:{}\r\nContent-Type: application/json\r\n\
         Connect-Protocol-Version: 1\r\nx-codeium-csrf-token: {}\r\nContent-Length: 2\r\n\r\n{{}}",
        hub.http_port, hub.csrf_token
    )
    .ok()?;
    let mut reply = Vec::new();
    stream.take(MAX_REPLY).read_to_end(&mut reply).ok()?;
    let body = reply.windows(4).position(|w| w == b"\r\n\r\n")? + 4;
    let head = String::from_utf8_lossy(&reply[..body]);
    if head.split_whitespace().nth(1) != Some("200") {
        return None;
    }
    let reply: Reply = serde_json::from_slice(&reply[body..]).ok()?;
    Some(reply.user_status.email).filter(|email| email.contains('@'))
}
