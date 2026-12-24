//! The custom agents agy can start with in a folder: Markdown files with a name and a
//! description at the top, in the repository or in the account's own `.gemini`.

use std::fs;
use std::path::{Path, PathBuf};

use serde::Serialize;

/// In a repository, and in an account's home.
const PROJECT: [&str; 2] = [".agents/agents", ".agent/agents"];
const ACCOUNT: [&str; 2] = [".gemini/config/agents", ".gemini/antigravity-cli/agents"];
/// The top of a longer file is enough, and a wrong one doesn't fill the memory.
const MOST: u64 = 1_000_000;

#[derive(Debug, PartialEq, Serialize)]
pub struct Agent {
    pub name: String,
    pub about: String,
}

/// By name. The same name counts once, and the project's comes first.
pub fn list(folder: &Path, home: Option<&Path>) -> Vec<Agent> {
    let mut places: Vec<PathBuf> = Vec::new();
    for at in up_to_repository(folder) {
        places.extend(PROJECT.map(|place| at.join(place)));
    }
    if let Some(home) = home {
        places.extend(ACCOUNT.map(|place| home.join(place)));
    }
    let mut agents: Vec<Agent> = Vec::new();
    for agent in places.iter().flat_map(|place| read(place)) {
        if !agents.iter().any(|known| known.name == agent.name) {
            agents.push(agent);
        }
    }
    agents.sort_by_key(|agent| agent.name.to_lowercase());
    agents
}

/// The folder and those above it in the same repository. Without one only the folder.
fn up_to_repository(folder: &Path) -> Vec<&Path> {
    let above: Vec<&Path> = folder.ancestors().collect();
    let top = above.iter().position(|at| at.join(".git").exists());
    above.into_iter().take(top.unwrap_or(0) + 1).collect()
}

/// `name.md` or `name/agent.md`, as agy looks for them.
fn read(place: &Path) -> Vec<Agent> {
    let Ok(entries) = fs::read_dir(place) else {
        return Vec::new();
    };
    entries
        .flatten()
        .filter_map(|entry| {
            let path = entry.path();
            let file = if path.is_dir() {
                path.join("agent.md")
            } else {
                path
            };
            let fits = file.extension().is_some_and(|end| end == "md")
                && fs::metadata(&file).is_ok_and(|meta| meta.is_file() && meta.len() < MOST);
            fits.then(|| parse(&fs::read_to_string(file).ok()?))?
        })
        .collect()
}

fn parse(text: &str) -> Option<Agent> {
    let mut lines = text.trim_start_matches('\u{feff}').lines();
    if lines.next()?.trim_end() != "---" {
        return None;
    }
    let (mut name, mut about) = (None, None);
    let mut keys: Vec<&str> = Vec::new();
    loop {
        let line = lines.next()?;
        if line.trim_end() == "---" {
            break;
        }
        // agy leaves out the whole file for these, so it couldn't be started with it.
        if line.starts_with('\t') {
            return None;
        }
        if let Some((key, text)) = line.split_once(':') {
            if !key.starts_with([' ', '#', '-']) {
                if keys.contains(&key) {
                    return None;
                }
                keys.push(key);
            }
            if key == "tools" && !is_list(text.trim(), lines.clone()) {
                return None;
            }
        }
        if let Some(text) = line.strip_prefix("name:") {
            name = value(text, "");
        } else if let Some(text) = line.strip_prefix("description:") {
            // A longer one begins on the next line.
            let next = lines.clone().next().unwrap_or_default();
            about = value(text, next);
        }
    }
    Some(Agent {
        name: name.filter(|name| !name.contains(char::is_control))?,
        about: about?,
    })
}

/// Names in brackets or one on each line. Other programs also take them with commas only.
fn is_list<'a>(text: &str, next: impl Iterator<Item = &'a str>) -> bool {
    if text.is_empty() {
        next.map(str::trim_start)
            .take_while(|line| line.starts_with("- "))
            .all(|line| !line.contains(": "))
    } else {
        text.starts_with('[')
    }
}

/// The simple values of YAML: plain or in quotes, perhaps with a comment behind.
fn value(text: &str, next: &str) -> Option<String> {
    let text = text.trim();
    let text = match text.chars().next()? {
        quote @ ('"' | '\'') => text[1..].split(quote).next()?,
        '|' | '>' => next.trim(),
        _ => text.split(" #").next()?.trim_end(),
    };
    (!text.is_empty()).then(|| text.to_owned())
}
