//! What a plugin runs by itself: hooks, MCP servers and sidecars. agy's own command turns a
//! plugin on as soon as it is installed and says nothing about them, so it is turned off
//! again here until the user has seen them.

use std::collections::BTreeMap;
use std::fs;
use std::hash::{DefaultHasher, Hash, Hasher};
use std::path::{Path, PathBuf};

use serde::Serialize;
use serde_json::Value;

use crate::agy;
use crate::core::Core;
use crate::model::{Problem, Result};

/// Real plugins have a few files. More than that isn't looked through.
const MOST: usize = 5000;
const LARGEST: u64 = 1_000_000;
/// Of all files together.
const ALL: u64 = 100_000_000;

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Runs {
    /// "hook", "server" or "sidecar".
    pub kind: &'static str,
    /// When it runs, such as "PreToolUse", or the name of the server.
    pub when: String,
    /// The whole command, or an address.
    pub command: String,
}

#[derive(Debug, Default, PartialEq, Serialize)]
pub struct Commands {
    pub runs: Vec<Runs>,
    /// Files that couldn't be understood, so there may be more.
    pub unclear: Vec<String>,
}

impl Commands {
    pub fn is_empty(&self) -> bool {
        self.runs.is_empty() && self.unclear.is_empty()
    }
}

/// The commands in the folder of a plugin.
pub fn commands(folder: &Path) -> Commands {
    let mut found = Commands::default();
    let mut read = |name: String, take: fn(&Value, &str, &mut Vec<Runs>) -> Option<()>| {
        let file = folder.join(&name);
        // A link that leads nowhere counts as well.
        if fs::symlink_metadata(&file).is_err() {
            return;
        }
        let small = fs::metadata(&file).is_ok_and(|meta| meta.is_file() && meta.len() < LARGEST);
        let value = small
            .then(|| fs::read(&file).ok())
            .flatten()
            .and_then(|text| serde_json::from_slice::<Value>(&text).ok());
        let about = name.split('/').nth(1).unwrap_or_default().to_owned();
        if value
            .and_then(|value| take(&value, &about, &mut found.runs))
            .is_none()
        {
            found.unclear.push(name);
        }
    };
    read("hooks.json".into(), hooks);
    // The second name is that of the open plugin format.
    read("mcp_config.json".into(), servers);
    read("mcp.json".into(), servers);
    let mut sidecars: Vec<String> = fs::read_dir(folder.join("sidecars"))
        .into_iter()
        .flatten()
        .flatten()
        .filter(|entry| entry.path().is_dir())
        .map(|entry| {
            format!(
                "sidecars/{}/sidecar.json",
                entry.file_name().to_string_lossy()
            )
        })
        .collect();
    sidecars.sort();
    for name in sidecars {
        read(name, sidecar);
    }
    found
}

/// Every command below an event, however deep it is.
fn hooks(value: &Value, _: &str, runs: &mut Vec<Runs>) -> Option<()> {
    fn below(value: &Value, when: &str, runs: &mut Vec<Runs>) {
        match value {
            Value::Array(all) => all.iter().for_each(|one| below(one, when, runs)),
            Value::Object(one) => {
                if let Some(command) = one.get("command").and_then(Value::as_str) {
                    runs.push(Runs {
                        kind: "hook",
                        when: when.to_owned(),
                        command: command.to_owned(),
                    });
                }
                for (key, value) in one {
                    // The event is the last name before the lists begin.
                    let inside = key == "hooks" || !value.is_array();
                    below(value, if inside { when } else { key }, runs);
                }
            }
            _ => {}
        }
    }
    below(&Value::Object(value.as_object()?.clone()), "", runs);
    Some(())
}

fn servers(value: &Value, _: &str, runs: &mut Vec<Runs>) -> Option<()> {
    let Some(servers) = value.as_object()?.get("mcpServers") else {
        return Some(());
    };
    for (name, server) in servers.as_object()? {
        let address = ["serverUrl", "url"]
            .iter()
            .find_map(|key| server[*key].as_str());
        runs.push(Runs {
            kind: "server",
            when: name.clone(),
            command: address.map_or_else(|| line(server), |url| Some(url.to_owned()))?,
        });
    }
    Some(())
}

fn sidecar(value: &Value, name: &str, runs: &mut Vec<Runs>) -> Option<()> {
    runs.push(Runs {
        kind: "sidecar",
        when: name.to_owned(),
        command: line(value)?,
    });
    Some(())
}

fn line(value: &Value) -> Option<String> {
    let mut line = value["command"].as_str()?.to_owned();
    for arg in value["args"].as_array().into_iter().flatten() {
        line.push(' ');
        line.push_str(&arg.as_str().map_or_else(|| arg.to_string(), str::to_owned));
    }
    Some(line)
}

/// Tells whether a plugin is another one than before, also when only a script changed. None
/// when it has too much to look through, and then it counts as another one.
fn content(folder: &Path) -> Option<u64> {
    let mut files: Vec<PathBuf> = Vec::new();
    let mut open = vec![folder.to_owned()];
    while let Some(at) = open.pop() {
        for entry in fs::read_dir(at).ok()?.flatten() {
            if entry.file_type().ok()?.is_dir() {
                open.push(entry.path());
            } else {
                files.push(entry.path());
            }
        }
        if files.len() > MOST {
            return None;
        }
    }
    files.sort();
    let mut left = ALL;
    let mut hash = DefaultHasher::new();
    for file in files {
        left = left.checked_sub(fs::metadata(&file).ok()?.len())?;
        file.hash(&mut hash);
        fs::read(&file).ok()?.hash(&mut hash);
    }
    Some(hash.finish())
}

/// Installs a plugin. Gives back those that are off now because they run something.
pub async fn install(app: &Core, home: &Path, source: &str) -> Result<Vec<String>> {
    // Only the content of those that are on, which the user has seen already.
    let before: BTreeMap<String, u64> = agy::plugin_folders(app, home)
        .await?
        .into_iter()
        .filter(|(_, _, on)| *on)
        .filter_map(|(name, folder, _)| Some((name, content(&folder)?)))
        .collect();
    let installed = agy::install_plugin(app, home, source).await;
    // Also looked at after a problem, because some of several may be there.
    let mut review = Vec::new();
    for (name, folder, on) in agy::plugin_folders(app, home).await? {
        let same = before.contains_key(&name) && before.get(&name) == content(&folder).as_ref();
        if same || commands(&folder).is_empty() {
            continue;
        }
        if on {
            agy::turn(app, home, "plugin", &name, false).await?;
        }
        review.push(name);
    }
    installed.map(|()| review)
}

/// What one of the account's plugins runs.
pub async fn of(app: &Core, home: &Path, name: &str) -> Result<Commands> {
    agy::plugin_folders(app, home)
        .await?
        .into_iter()
        .find(|(known, ..)| known == name)
        .map(|(_, folder, _)| commands(&folder))
        .ok_or_else(|| Problem::new("extra_missing"))
}
