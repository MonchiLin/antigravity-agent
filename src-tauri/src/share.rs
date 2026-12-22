//! Lets an account use the skills and plugins the user already has.
//!
//! Antigravity reads `skills.json` and `plugins.json` from the config folder and
//! loads the folders they list. Nothing is copied or linked, so removing an
//! account can't touch the originals, and new skills show up by themselves.

use std::fs;
use std::io;
use std::path::Path;

use serde_json::{json, Map, Value};

use crate::model::{Problem, Result};

#[derive(Clone, Copy)]
pub enum Shared {
    Skills,
    Plugins,
}

impl Shared {
    fn name(self) -> &'static str {
        match self {
            Shared::Skills => "skills",
            Shared::Plugins => "plugins",
        }
    }
}

/// Adds or removes the user's own folder. Entries the user or a client added to
/// the account's file stay as they are.
pub fn set(home: &Path, real_home: &Path, what: Shared, on: bool) -> Result<()> {
    let config = home.join(".gemini/config");
    let file = config.join(format!("{}.json", what.name()));
    let source = real_home.join(".gemini/config").join(what.name());
    // Antigravity's own examples use forward slashes, also on Windows.
    let source = source.to_string_lossy().replace('\\', "/");
    change(&config, &file, &source, on).map_err(|e| Problem::with("share_failed", e))
}

fn change(config: &Path, file: &Path, source: &str, on: bool) -> io::Result<()> {
    let mut root = match fs::read(file) {
        Ok(bytes) => serde_json::from_slice::<Map<String, Value>>(&bytes)?,
        Err(e) if e.kind() == io::ErrorKind::NotFound => Map::new(),
        Err(e) => return Err(e),
    };
    let entries = root.entry("entries").or_insert_with(|| json!([]));
    let Some(entries) = entries.as_array_mut() else {
        return Err(io::Error::new(
            io::ErrorKind::InvalidData,
            "\"entries\" is not a list",
        ));
    };
    entries.retain(|entry| entry["path"] != source);
    if on {
        entries.push(json!({ "path": source }));
    }
    let empty = entries.is_empty() && root.len() == 1;
    if empty {
        return match fs::remove_file(file) {
            Err(e) if e.kind() != io::ErrorKind::NotFound => Err(e),
            _ => Ok(()),
        };
    }
    fs::create_dir_all(config)?;
    let next = file.with_extension("json.tmp");
    fs::write(&next, serde_json::to_vec_pretty(&root)?)?;
    fs::rename(next, file)
}
