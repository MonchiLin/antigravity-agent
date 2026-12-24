//! Which account a project could move to, and how its conversation comes along.

use std::collections::HashMap;
use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::time::Duration;

use rusqlite::{Connection, OpenFlags};
use serde::{Deserialize, Serialize};

use crate::model::{Account, Data, Project, Quota};
use crate::store::Store;
use crate::{alerts, remote};

/// Below this an account counts as used up.
const EMPTY: f64 = 0.05;
/// The other account needs at least this much, so projects don't move back and
/// forth between two accounts that are both almost used up.
const ENOUGH: f64 = 0.25;
pub const DATA: &str = ".gemini/antigravity-cli";
/// Switches that are remembered.
pub const KEPT: usize = 100;

#[derive(Debug, Clone, Copy, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Mode {
    #[default]
    Off,
    /// Offer the switch and wait for the user.
    Ask,
    Auto,
}

/// Which account each project could move to. Empty while this is turned off.
pub fn suggestions(data: &Data) -> HashMap<String, String> {
    if data.settings.switch_mode == Mode::Off {
        return HashMap::new();
    }
    data.projects
        .iter()
        .filter_map(|p| Some((p.id.clone(), target(data, p)?.id.clone())))
        .collect()
}

pub fn target<'a>(data: &'a Data, project: &Project) -> Option<&'a Account> {
    // The conversation is on the other system and wouldn't come along.
    if remote::place(&project.path).is_some() {
        return None;
    }
    let takes_part = |a: &&Account| data.settings.switch_accounts.contains(&a.id);
    let current = data
        .accounts
        .iter()
        .filter(takes_part)
        .find(|a| Some(&a.id) == project.account_id.as_ref())?;
    let shown = |account: &Account| {
        account
            .quota
            .as_ref()
            .map(|quota| quota.without(&data.settings.hidden_models))
    };
    let quota = shown(current)?;
    let empty: Vec<&str> = left(&quota)
        .filter(|(_, left)| *left < EMPTY)
        .map(|(name, _)| name)
        .collect();
    if empty.is_empty() {
        return None;
    }
    data.accounts
        .iter()
        .filter(takes_part)
        .filter(|a| a.id != current.id && a.problem.is_none() && !a.paused)
        // What counts is what the current account no longer has.
        .filter_map(|a| {
            let quota = shown(a)?;
            let least = empty
                .iter()
                .map(|name| {
                    left(&quota)
                        .find(|(n, _)| n == name)
                        .map_or(0.0, |(_, l)| l)
                })
                .min_by(f64::total_cmp)?;
            (least >= ENOUGH).then_some((a, least))
        })
        .max_by(|(_, a), (_, b)| a.total_cmp(b))
        .map(|(account, _)| account)
}

/// The tightest limit of each group of models.
fn left(quota: &Quota) -> impl Iterator<Item = (&str, f64)> {
    quota.groups.iter().filter_map(|group| {
        let least = group
            .buckets
            .iter()
            // A limit whose reset has passed is only waiting to be checked again.
            .map(|b| {
                if alerts::is_past(b.resets_at.as_deref()) {
                    1.0
                } else {
                    b.remaining
                }
            })
            .min_by(f64::total_cmp)?;
        Some((group.name.as_str(), least))
    })
}

/// The conversation agy last had in this folder, from its own list.
pub fn last_conversation(home: &Path, folder: &Path) -> Option<String> {
    let list = fs::read(home.join(DATA).join("cache/last_conversations.json")).ok()?;
    let list: HashMap<String, String> = serde_json::from_slice(&list).ok()?;
    let wanted =
        [Some(folder.to_owned()), folder.canonicalize().ok()].map(|p| p.map(|p| plain(&p)));
    let id = list
        .into_iter()
        .find(|(path, _)| wanted.contains(&Some(plain(Path::new(path)))))?
        .1;
    // It becomes part of a path and of a command.
    uuid::Uuid::parse_str(&id).is_ok().then_some(id)
}

/// The same folder can be written in several ways, above all on Windows.
pub fn plain(path: &Path) -> String {
    let text = path.to_string_lossy().replace('\\', "/");
    let text = text.trim_start_matches("//?/").trim_end_matches('/');
    if cfg!(windows) {
        text.to_lowercase()
    } else {
        text.to_owned()
    }
}

pub fn file(home: &Path, id: &str) -> PathBuf {
    home.join(DATA)
        .join("conversations")
        .join(format!("{id}.db"))
}

pub fn read_only(path: &Path) -> rusqlite::Result<Connection> {
    let db = Connection::open_with_flags(
        path,
        OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_NO_MUTEX,
    )?;
    db.busy_timeout(Duration::from_secs(5))?;
    Ok(db)
}

/// Copies one conversation. The original stays, so nothing is lost if the other
/// account can't open it.
pub fn copy_conversation(from: &Path, to: &Path, id: &str) -> io::Result<()> {
    let target = file(to, id);
    fs::create_dir_all(target.parent().unwrap_or(to))?;
    let part = target.with_extension("db.part");
    remove(&part)?;
    // SQLite makes the copy, because an open terminal keeps recent messages in a
    // second file.
    read_only(&file(from, id))
        .and_then(|db| {
            db.execute("vacuum into ?1", [part.to_string_lossy()])
                .map(drop)
        })
        .map_err(io::Error::other)?;
    // These belong to the copy that is being replaced.
    for extra in ["db-wal", "db-shm"] {
        remove(&target.with_extension(extra))?;
    }
    fs::rename(&part, &target)?;
    // The files the conversation refers to, such as plans and images.
    let files = from.join(DATA).join("brain").join(id);
    if files.is_dir() {
        copy_folder(&files, &to.join(DATA).join("brain").join(id))?;
    }
    Ok(())
}

fn remove(path: &Path) -> io::Result<()> {
    match fs::remove_file(path) {
        Err(e) if e.kind() != io::ErrorKind::NotFound => Err(e),
        _ => Ok(()),
    }
}

fn copy_folder(from: &Path, to: &Path) -> io::Result<()> {
    fs::create_dir_all(to)?;
    for entry in fs::read_dir(from)? {
        let entry = entry?;
        let (kind, target) = (entry.file_type()?, to.join(entry.file_name()));
        if kind.is_dir() {
            copy_folder(&entry.path(), &target)?;
        } else if kind.is_file() {
            fs::copy(entry.path(), target)?;
        }
    }
    Ok(())
}

/// Forgets a removed account.
pub fn forget(data: &mut Data, id: &str) {
    data.settings.switch_accounts.retain(|other| other != id);
}

/// Projects that have a conversation to go on with.
pub fn resumable(store: &Store, data: &Data) -> Vec<String> {
    data.projects
        .iter()
        // Their conversations are on the other system.
        .filter(|project| remote::place(&project.path).is_none())
        .filter(|project| {
            project.account_id.as_deref().is_some_and(|account| {
                let home = store.account_home(account);
                last_conversation(&home, Path::new(&project.path))
                    .is_some_and(|id| file(&home, &id).is_file())
            })
        })
        .map(|project| project.id.clone())
        .collect()
}
