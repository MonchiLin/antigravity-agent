//! What agy may do without asking in the terminal: the rules in an account's own
//! `settings.json`, which agy also adds to when the user chooses "always allow".

use std::fs;
use std::io;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

use crate::model::{Problem, Result};
use crate::{share, switch};

const RULES: &str = "permissions";
/// agy ignores rules with another action, and the user would think that they work.
const ACTIONS: [&str; 7] = [
    "command",
    "read_file",
    "write_file",
    "read_url",
    "execute_url",
    "mcp",
    "unsandboxed",
];
const LONGEST: usize = 1000;

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Effect {
    Allow,
    Ask,
    Deny,
}

impl Effect {
    const ALL: [Self; 3] = [Self::Allow, Self::Ask, Self::Deny];

    fn key(self) -> &'static str {
        match self {
            Self::Allow => "allow",
            Self::Ask => "ask",
            Self::Deny => "deny",
        }
    }
}

#[derive(Debug, Serialize)]
pub struct Rule {
    pub effect: Effect,
    pub rule: String,
}

pub fn list(home: &Path) -> Result<Vec<Rule>> {
    let (_, root) = load(home)?;
    let rules = rules(&root)?;
    Ok(Effect::ALL
        .into_iter()
        .flat_map(|effect| {
            texts(&rules, effect).map(move |rule| Rule {
                effect,
                rule: rule.to_owned(),
            })
        })
        .collect())
}

/// Adds a rule. The same one in another list is taken out there, so it does what was
/// chosen last.
pub fn add(home: &Path, effect: Effect, rule: &str) -> Result<()> {
    let rule = valid(rule)?;
    change(home, |rules| {
        for other in Effect::ALL.into_iter().filter(|other| *other != effect) {
            take(rules, other, &rule)?;
        }
        let list = rules
            .entry(effect.key())
            .or_insert_with(|| Value::Array(Vec::new()));
        let list = list.as_array_mut().ok_or_else(unknown)?;
        if !list.iter().any(|known| known.as_str() == Some(&rule)) {
            list.push(rule.into());
        }
        Ok(())
    })
}

pub fn remove(home: &Path, effect: Effect, rule: &str) -> Result<()> {
    change(home, |rules| {
        if take(rules, effect, rule)? {
            Ok(())
        } else {
            Err(Problem::new("permission_gone"))
        }
    })
}

/// Reads the file again for each change, so what agy wrote meanwhile stays.
fn change(home: &Path, edit: impl FnOnce(&mut Map<String, Value>) -> Result<()>) -> Result<()> {
    let (file, mut root) = load(home)?;
    let mut rules = rules(&root)?;
    edit(&mut rules)?;
    root.insert(RULES.into(), rules.into());
    if let Some(folder) = file.parent() {
        fs::create_dir_all(folder).map_err(failed)?;
    }
    share::write(&file, &root).map_err(failed)
}

fn load(home: &Path) -> Result<(PathBuf, Map<String, Value>)> {
    let mut file = home.join(switch::DATA).join("settings.json");
    if fs::symlink_metadata(&file).is_ok_and(|meta| meta.is_symlink()) {
        file = fs::canonicalize(&file).map_err(failed)?;
    }
    let root = share::read(&file).map_err(failed)?;
    Ok((file, root))
}

fn rules(root: &Map<String, Value>) -> Result<Map<String, Value>> {
    match root.get(RULES) {
        None | Some(Value::Null) => Ok(Map::new()),
        Some(Value::Object(rules)) => Ok(rules.clone()),
        Some(_) => Err(unknown()),
    }
}

fn texts(rules: &Map<String, Value>, effect: Effect) -> impl Iterator<Item = &str> {
    rules
        .get(effect.key())
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(Value::as_str)
}

fn take(rules: &mut Map<String, Value>, effect: Effect, rule: &str) -> Result<bool> {
    let Some(list) = rules.get_mut(effect.key()) else {
        return Ok(false);
    };
    let list = list.as_array_mut().ok_or_else(unknown)?;
    let before = list.len();
    list.retain(|known| known.as_str() != Some(rule));
    Ok(list.len() < before)
}

fn valid(rule: &str) -> Result<String> {
    let invalid = || Problem::new("permission_invalid");
    let rule = rule.trim();
    let (action, target) = rule
        .strip_suffix(')')
        .and_then(|rule| rule.split_once('('))
        .ok_or_else(invalid)?;
    let target = target.trim();
    if !ACTIONS.contains(&action)
        || target.is_empty()
        || rule.chars().count() > LONGEST
        || rule.chars().any(char::is_control)
    {
        return Err(invalid());
    }
    Ok(format!("{action}({target})"))
}

fn unknown() -> Problem {
    Problem::with("permission_failed", "permissions")
}

fn failed(e: io::Error) -> Problem {
    Problem::with("permission_failed", e)
}
