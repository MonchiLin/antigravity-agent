//! What agy leaves behind when it deletes a conversation: the folder with the whole
//! transcript and with files such as plans. It is deleted here, after the numbers of
//! tokens were saved, so the usage stays right without any text.

use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime};

use serde::Serialize;

use crate::model::{Problem, Result};
use crate::talks::{self, Place};
use crate::usage;

/// A new conversation may have its folder before anything else.
const NEW: Duration = Duration::from_secs(24 * 60 * 60);

#[derive(Debug, Default, PartialEq, Serialize)]
pub struct Leftovers {
    pub count: usize,
    pub bytes: u64,
}

/// The conversations with all helpers they started and all side questions asked in them,
/// because agy deletes those as well.
pub fn with_helpers(data: &Path, ids: &[String]) -> Vec<String> {
    let mut helpers: HashMap<String, Vec<String>> = HashMap::new();
    let started = talks::starters(data).unwrap_or_default();
    let asked = talks::side_questions(data).unwrap_or_default();
    for (helper, starter) in started.into_iter().chain(asked) {
        helpers.entry(starter).or_default().push(helper);
    }
    let mut all: Vec<String> = Vec::new();
    let mut next: Vec<String> = ids.to_vec();
    while let Some(id) = next.pop() {
        if all.contains(&id) {
            continue;
        }
        next.extend(helpers.get(&id).cloned().unwrap_or_default());
        all.push(id);
    }
    all
}

/// Deletes what is left of these, except of those that agy still has.
pub fn remove(home: &Path, ids: &[String]) -> Result<()> {
    let data = home.join(Place::Terminal.data());
    for id in ids.iter().filter(|id| is_gone(&data, id)) {
        let failed = |e| Problem::with("leftovers_failed", e);
        let folder = data.join("brain").join(id);
        if folder.is_dir() {
            fs::remove_dir_all(&folder).map_err(failed)?;
        }
        let notes = data.join(format!("annotations/{id}.pbtxt"));
        if notes.is_file() {
            fs::remove_file(notes).map_err(failed)?;
        }
    }
    Ok(())
}

/// No database, no original from before it was shrunk, and nobody has it open.
fn is_gone(data: &Path, id: &str) -> bool {
    // It becomes part of a path that is deleted.
    uuid::Uuid::parse_str(id).is_ok_and(|known| known.to_string() == id)
        && !data.join(format!("conversations/{id}.db")).exists()
        && !data
            .join(format!("conversations_precompact/{id}.db"))
            .exists()
        && !talks::is_open(data, id)
}

/// Those of conversations that were deleted earlier. None while agy's list can't be read.
fn earlier(home: &Path) -> Vec<(String, PathBuf)> {
    let data = home.join(Place::Terminal.data());
    let Ok(listed) = talks::ids(&data) else {
        return Vec::new();
    };
    let listed: HashSet<String> = listed.into_iter().collect();
    fs::read_dir(data.join("brain"))
        .into_iter()
        .flatten()
        .flatten()
        // Not a link, which could lead somewhere else.
        .filter(|entry| entry.file_type().is_ok_and(|kind| kind.is_dir()))
        .filter_map(|entry| Some((entry.file_name().into_string().ok()?, entry.path())))
        .filter(|(id, folder)| {
            !listed.contains(id) && is_gone(&data, id) && size(folder).1.is_some_and(is_old)
        })
        .collect()
}

fn is_old(changed: SystemTime) -> bool {
    changed.elapsed().is_ok_and(|age| age > NEW)
}

/// The bytes in a folder, and when something in it was changed last.
pub(crate) fn size(folder: &Path) -> (u64, Option<SystemTime>) {
    let mut sum = (0, fs::metadata(folder).and_then(|m| m.modified()).ok());
    for entry in fs::read_dir(folder).into_iter().flatten().flatten() {
        let Ok(meta) = entry.metadata() else { continue };
        let (bytes, changed) = if meta.is_dir() {
            size(&entry.path())
        } else {
            (meta.len(), meta.modified().ok())
        };
        sum = (sum.0 + bytes, sum.1.max(changed));
    }
    sum
}

pub fn count(home: &Path) -> Leftovers {
    let all = earlier(home);
    Leftovers {
        count: all.len(),
        bytes: all.iter().map(|(_, folder)| size(folder).0).sum(),
    }
}

pub fn remove_earlier(home: &Path) -> Result<()> {
    let ids: Vec<String> = earlier(home).into_iter().map(|(id, _)| id).collect();
    usage::keep(home, &ids).map_err(|e| Problem::with("leftovers_failed", e))?;
    remove(home, &ids)
}
