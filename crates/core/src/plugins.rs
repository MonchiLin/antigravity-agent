//! What a plugin runs by itself: hooks, MCP servers and sidecars. agy's own command turns a
//! plugin on as soon as it is installed and says nothing about them, so it is turned off
//! again here until the user has seen them.

use std::collections::BTreeMap;
use std::fs;
use std::hash::{DefaultHasher, Hash, Hasher};
use std::path::{Path, PathBuf};

use jsonc_parser::ast::{Object, Value};
use jsonc_parser::{parse_to_ast, CollectOptions};
use serde::Serialize;

use crate::agy;
use crate::core::Core;
use crate::jsonc;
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
        let about = name.split('/').nth(1).unwrap_or_default();
        let mut understood = || -> Option<()> {
            let text = jsonc::text(&small.then(|| fs::read(&file).ok())??).ok()?;
            let tree = parse_to_ast(&text, &CollectOptions::default(), &jsonc::LIKE_AGY).ok()?;
            take(&tree.value?, about, &mut found.runs)
        };
        if understood().is_none() {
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
    fn below(value: &Value, when: &str, runs: &mut Vec<Runs>) -> Option<()> {
        match value {
            Value::Array(all) => all
                .elements
                .iter()
                .try_for_each(|one| below(one, when, runs)),
            Value::Object(one) => {
                runs.extend(lines(one, &["command"])?.into_iter().map(|command| Runs {
                    kind: "hook",
                    when: when.to_owned(),
                    command,
                }));
                one.properties.iter().try_for_each(|property| {
                    let key = property.name.as_str();
                    // The event is the last name before the lists begin.
                    let inside = same(key, "hooks") || !matches!(property.value, Value::Array(_));
                    below(&property.value, if inside { when } else { key }, runs)
                })
            }
            _ => Some(()),
        }
    }
    object(value).and_then(|_| below(value, "", runs))
}

fn servers(value: &Value, _: &str, runs: &mut Vec<Runs>) -> Option<()> {
    for servers in under(object(value)?, "mcpServers") {
        for server in &object(servers)?.properties {
            let programs = lines(object(&server.value)?, &["command"])?;
            let addresses = ["serverUrl", "url"]
                .iter()
                .flat_map(|name| object(&server.value).map(|server| under(server, name)))
                .flatten()
                .map(string)
                .collect::<Option<Vec<String>>>()?;
            let known = !programs.is_empty() || !addresses.is_empty();
            runs.extend(programs.into_iter().chain(addresses).map(|command| Runs {
                kind: "server",
                when: server.name.as_str().to_owned(),
                command,
            }));
            known.then_some(())?;
        }
    }
    Some(())
}

fn sidecar(value: &Value, name: &str, runs: &mut Vec<Runs>) -> Option<()> {
    // One that is built in starts conversations at certain times.
    let all = lines(object(value)?, &["command", "builtin"])?;
    let known = !all.is_empty();
    runs.extend(all.into_iter().map(|command| Runs {
        kind: "sidecar",
        when: name.to_owned(),
        command,
    }));
    known.then_some(())
}

/// The commands under these names, each with its arguments. None when one of them is
/// something else than expected.
fn lines(from: &Object, names: &[&str]) -> Option<Vec<String>> {
    let mut args = Vec::new();
    for list in under(from, "args") {
        let Value::Array(list) = list else {
            return None;
        };
        args.push(
            list.elements
                .iter()
                .map(string)
                .collect::<Option<Vec<_>>>()?,
        );
    }
    if args.is_empty() {
        args.push(Vec::new());
    }
    let mut lines = Vec::new();
    for command in names.iter().flat_map(|name| under(from, name)) {
        let command = string(command)?;
        // agy takes one of several lists, so none may be missing here.
        lines.extend(args.iter().map(|args| {
            let words = std::iter::once(&command).chain(args);
            words.map(String::as_str).collect::<Vec<_>>().join(" ")
        }));
    }
    Some(lines)
}

fn object<'a, 'b>(value: &'a Value<'b>) -> Option<&'a Object<'b>> {
    match value {
        Value::Object(object) => Some(object),
        _ => None,
    }
}

fn string(value: &Value) -> Option<String> {
    match value {
        Value::StringLit(text) => Some(text.value.to_string()),
        _ => None,
    }
}

/// All that is there under a name, because agy also takes one that is there twice.
fn under<'a, 'b>(
    object: &'a Object<'b>,
    name: &'a str,
) -> impl Iterator<Item = &'a Value<'b>> + use<'a, 'b> {
    let fits = move |property: &&jsonc_parser::ast::ObjectProp| same(property.name.as_str(), name);
    object.properties.iter().filter(fits).map(|p| &p.value)
}

/// agy doesn't care about capital letters in names. Two other letters count as small ones.
fn same(name: &str, wanted: &str) -> bool {
    let small = |c: char| match c {
        '\u{17f}' => 's',
        '\u{212a}' => 'k',
        c => c.to_ascii_lowercase(),
    };
    name.chars().map(small).eq(wanted.chars().map(small))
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
