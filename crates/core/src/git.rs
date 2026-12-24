//! Gives an account its own Git identity and SSH key.
//!
//! The account gets a small configuration of its own that first loads the
//! user's and then replaces only these values. The user's files are never
//! changed, and what a repository sets for itself still wins.

use std::ffi::OsString;
use std::fs;
use std::io;
use std::path::{Path, PathBuf};

use crate::model::{Account, Problem, Result};
use crate::{agy, proxy};

const GLOBAL: &str = "GIT_CONFIG_GLOBAL";
const FILE: &str = "account.gitconfig";
/// The same for the user's own terminals.
const TERMINAL_FILE: &str = "terminal.gitconfig";
const KNOWN_HOSTS: &str = "account.known_hosts";

/// The environment for everything opened with this account.
pub fn environment(
    home: &Path,
    real_home: &Path,
    account: &Account,
) -> Result<Vec<(&'static str, OsString)>> {
    let mut env = agy::environment(home, real_home, account.share_dev_config);
    env.extend(proxy::environment(&account.proxy));
    if !has_own(account)? {
        return Ok(env);
    }
    let shared = if account.share_dev_config {
        shared(&env, real_home)
    } else {
        Vec::new()
    };
    let file = home.join(FILE);
    write(&file, &config(home, real_home, account, &shared))
        .map_err(|e| Problem::with("storage", e))?;
    env.retain(|(key, _)| *key != GLOBAL);
    env.push((GLOBAL, file.into()));
    Ok(env)
}

/// What a terminal of the user needs to commit and push as this account. The user's own
/// configuration is always loaded there, because it is the user who works in it.
pub fn terminal(
    home: &Path,
    real_home: &Path,
    account: &Account,
) -> Result<Vec<(&'static str, OsString)>> {
    if !has_own(account)? {
        return Ok(Vec::new());
    }
    let file = home.join(TERMINAL_FILE);
    write(&file, &config(home, real_home, account, &own(real_home)))
        .map_err(|e| Problem::with("storage", e))?;
    Ok(vec![(GLOBAL, file.into())])
}

/// Whether the account has its own identity or key.
fn has_own(account: &Account) -> Result<bool> {
    if let Some(key) = &account.ssh_key {
        // Falling back to another key would push as somebody else.
        if !Path::new(key).is_file() {
            return Err(Problem::with("ssh_key_missing", key));
        }
    }
    Ok(!account.git_name.is_empty() || !account.git_email.is_empty() || account.ssh_key.is_some())
}

/// The user's configuration, as far as the account may use it.
fn shared(env: &[(&'static str, OsString)], real_home: &Path) -> Vec<PathBuf> {
    if std::env::var_os(GLOBAL).is_none() && !env.iter().any(|(key, _)| *key == GLOBAL) {
        return Vec::new();
    }
    own(real_home)
}

/// The user's own configuration, in the order Git reads it.
fn own(real_home: &Path) -> Vec<PathBuf> {
    if let Some(file) = std::env::var_os(GLOBAL) {
        return vec![file.into()];
    }
    [".config/git/config", ".gitconfig"]
        .iter()
        .map(|name| real_home.join(name))
        .filter(|path| path.is_file())
        .collect()
}

fn config(home: &Path, real_home: &Path, account: &Account, shared: &[PathBuf]) -> String {
    let mut text = String::from("# Written by Antigravity Agent each time this account opens.\n");
    for path in shared {
        text += &format!("[include]\n\tpath = {}\n", value(&slashes(path)));
    }
    if !account.git_name.is_empty() {
        text += &format!("[user]\n\tname = {}\n", value(&account.git_name));
    }
    if !account.git_email.is_empty() {
        text += &format!("[user]\n\temail = {}\n", value(&account.git_email));
    }
    if let Some(key) = &account.ssh_key {
        // New hosts go into the account's own list, which comes first. Hosts the
        // user already trusts are only read.
        let hosts = [home.join(KNOWN_HOSTS), real_home.join(".ssh/known_hosts")]
            .map(|path| format!("\"{}\"", tokens(&slashes(&path))))
            .join(" ");
        let command = format!(
            // Not "-i", which leaves "%%" in the path as it is.
            "ssh -o {} -o IdentitiesOnly=yes -o {}",
            quote(&format!(
                "IdentityFile=\"{}\"",
                tokens(&slashes(Path::new(key)))
            )),
            quote(&format!("UserKnownHostsFile={hosts}")),
        );
        text += &format!("[core]\n\tsshCommand = {}\n", value(&command));
    }
    text
}

/// Git and its shell read a backslash as an escape, also on Windows.
fn slashes(path: &Path) -> String {
    let text = path.to_string_lossy();
    if cfg!(windows) {
        text.replace('\\', "/")
    } else {
        text.into_owned()
    }
}

/// A value in Git's configuration format.
fn value(text: &str) -> String {
    format!("\"{}\"", text.replace('\\', "\\\\").replace('"', "\\\""))
}

/// Git runs the command in a shell.
fn quote(text: &str) -> String {
    format!("'{}'", text.replace('\'', r"'\''"))
}

/// SSH replaces "%" sequences in paths.
fn tokens(text: &str) -> String {
    text.replace('%', "%%")
}

fn write(file: &Path, text: &str) -> io::Result<()> {
    if fs::read_to_string(file).is_ok_and(|old| old == text) {
        return Ok(());
    }
    fs::write(file, text)
}

/// Checks what the user entered. An empty value means the user's own.
pub fn valid(text: &str) -> Result<String> {
    let text = text.trim();
    if text.chars().any(|c| c.is_control() || "<>".contains(c)) {
        return Err(Problem::new("git_invalid"));
    }
    Ok(text.to_owned())
}

/// SSH needs the private key, but the public one next to it is easily chosen.
pub fn valid_key(path: Option<String>) -> Result<Option<String>> {
    let Some(path) = path.filter(|p| !p.is_empty()) else {
        return Ok(None);
    };
    let private = path.strip_suffix(".pub").unwrap_or(&path);
    let head = fs::File::open(private).and_then(|mut file| {
        let mut head = [0; 64];
        let read = io::Read::read(&mut file, &mut head)?;
        Ok(String::from_utf8_lossy(&head[..read]).into_owned())
    });
    match head {
        Ok(head) if head.contains("PRIVATE KEY") => Ok(Some(private.to_owned())),
        _ => Err(Problem::with("ssh_key_invalid", private)),
    }
}
