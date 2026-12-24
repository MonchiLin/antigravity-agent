//! The rules agy follows: `AGENTS.md` in a project's folder, and in an account's own
//! `.gemini` for all of its projects. Older setups have a `GEMINI.md` instead.

use std::fs;
use std::io;
use std::path::{Path, PathBuf};

use serde::Serialize;

use crate::model::{Problem, Result};

/// In the order in which one is used when there are several.
const NAMES: [&str; 2] = ["AGENTS.md", "GEMINI.md"];
/// Rules are part of every request, so longer ones are a mistake.
const MOST: u64 = 200_000;

#[derive(Debug, Serialize)]
pub struct Rules {
    /// The file they are in, or would be in.
    pub name: String,
    pub text: String,
    /// Another file with rules in the same folder, which agy follows as well.
    pub also: Option<String>,
}

/// The rules in the folder. Without a file they are empty.
pub fn read(folder: &Path) -> Result<Rules> {
    let found: Vec<&str> = NAMES
        .into_iter()
        .filter(|name| folder.join(name).is_file())
        .collect();
    let name = found.first().copied().unwrap_or(NAMES[0]);
    Ok(Rules {
        name: name.to_owned(),
        text: load(&folder.join(name))?.unwrap_or_default(),
        also: found.get(1).map(|name| (*name).to_owned()),
    })
}

/// Replaces the rules, if they still are what the user has seen.
pub fn write(folder: &Path, name: &str, seen: &str, text: &str) -> Result<()> {
    if !NAMES.contains(&name) {
        return Err(Problem::new("rules_failed"));
    }
    let file = target(&folder.join(name)).map_err(failed)?;
    let now = load(&file)?;
    if now.as_deref().unwrap_or_default() != seen {
        return Err(Problem::with("rules_changed", name));
    }
    // The window only knows single line ends.
    let windows = now.as_deref().is_some_and(|old| old.contains("\r\n"));
    let text = text.replace("\r\n", "\n");
    let text = if windows {
        text.replace('\n', "\r\n")
    } else {
        text
    };
    if text.len() as u64 > MOST {
        return Err(Problem::new("rules_long"));
    }
    let save = || -> io::Result<()> {
        if let Some(parent) = file.parent() {
            fs::create_dir_all(parent)?;
        }
        // Never half written, and with the permissions it had.
        let part = file.with_extension("md.tmp");
        fs::write(&part, &text)?;
        if let Ok(meta) = fs::metadata(&file) {
            fs::set_permissions(&part, meta.permissions())?;
        }
        fs::rename(&part, &file)
    };
    save().map_err(failed)
}

/// Rules are often a link to a file for several tools, which has to stay one.
fn target(file: &Path) -> io::Result<PathBuf> {
    match fs::symlink_metadata(file) {
        Ok(meta) if meta.is_symlink() => fs::canonicalize(file),
        _ => Ok(file.to_owned()),
    }
}

fn load(file: &Path) -> Result<Option<String>> {
    match fs::metadata(file) {
        Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(None),
        Ok(meta) if meta.len() > MOST => return Err(Problem::new("rules_long")),
        _ => {}
    }
    match fs::read(file) {
        // Saved again, anything else would be damaged.
        Ok(bytes) => String::from_utf8(bytes)
            .map(Some)
            .map_err(|_| Problem::new("rules_text")),
        Err(e) => Err(failed(e)),
    }
}

fn failed(e: io::Error) -> Problem {
    Problem::with("rules_failed", e)
}
