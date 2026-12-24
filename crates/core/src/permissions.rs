//! What agy may do without asking in the terminal: the rules in an account's own
//! `settings.json`, which agy also adds to when the user chooses "always allow".

use std::fs;
use std::io;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

use crate::command_rules::{self, Flaw};
use crate::model::{Problem, Result};
use crate::{share, switch};

const RULES: &str = "permissions";
const COMMAND: &str = "command";
/// agy ignores rules with another action, and the user would think that they work.
const ACTIONS: [&str; 7] = [
    COMMAND,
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
    /// As agy has it.
    pub rule: String,
    /// As a user would write it.
    pub shown: String,
    /// Why it doesn't do what one would think.
    pub flaw: Option<Flaw>,
    /// What to add instead, if it stops less or allows more than it should.
    pub instead: Option<String>,
}

impl Rule {
    fn new(effect: Effect, rule: &str) -> Self {
        let mut new = Self {
            effect,
            rule: rule.to_owned(),
            shown: rule.to_owned(),
            flaw: None,
            instead: None,
        };
        let command = split(rule).filter(|(action, _)| cfg!(windows) && *action == COMMAND);
        if let Some((_, command)) = command {
            if let Some(written) = command_rules::written(effect, command) {
                new.shown = join(COMMAND, &written);
            } else if let Some((flaw, command)) = command_rules::flaw(command) {
                new.flaw = Some(flaw);
                // agy itself allows whole commands like this. Allowing less is no risk.
                if (effect, flaw) != (Effect::Allow, Flaw::Exact) {
                    new.instead = Some(join(COMMAND, command));
                }
            }
        }
        new
    }
}

pub fn list(home: &Path) -> Result<Vec<Rule>> {
    let (_, root) = load(home)?;
    let rules = rules(&root)?;
    Ok(Effect::ALL
        .into_iter()
        .flat_map(|effect| texts(&rules, effect).map(move |rule| Rule::new(effect, rule)))
        .collect())
}

/// Adds a rule. The same one in another list is taken out there, so it does what was
/// chosen last.
pub fn add(home: &Path, effect: Effect, rule: &str) -> Result<()> {
    let (action, target) = valid(rule)?;
    let (rule, forms) = if cfg!(windows) && action == COMMAND && command_rules::is_plain(&target) {
        let forms = command_rules::forms(&target).map(|form| join(&action, &form));
        let rule = join(&action, &command_rules::pattern(effect, &target));
        (rule, forms.to_vec())
    } else {
        let rule = join(&action, &target);
        (rule.clone(), vec![rule])
    };
    change(home, |rules| {
        for other in Effect::ALL {
            for form in forms.iter().filter(|f| other != effect || **f != rule) {
                take(rules, other, form)?;
            }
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

fn split(rule: &str) -> Option<(&str, &str)> {
    rule.strip_suffix(')')?.split_once('(')
}

fn join(action: &str, target: &str) -> String {
    format!("{action}({target})")
}

/// The action and what it is about.
fn valid(rule: &str) -> Result<(String, String)> {
    let invalid = || Problem::new("permission_invalid");
    let rule = rule.trim();
    let (action, target) = split(rule).ok_or_else(invalid)?;
    let mut target = target.trim().to_owned();
    if action == COMMAND && command_rules::is_plain(&target) {
        target = target.split_whitespace().collect::<Vec<_>>().join(" ");
        // agy would look for the star itself. What follows is covered anyway.
        if let Some(command) = target.strip_suffix(" *") {
            target = command.to_owned();
        }
    }
    if !ACTIONS.contains(&action)
        || target.is_empty()
        || rule.chars().count() > LONGEST
        || rule.chars().any(char::is_control)
    {
        return Err(invalid());
    }
    Ok((action.to_owned(), target))
}

fn unknown() -> Problem {
    Problem::with("permission_failed", "permissions")
}

fn failed(e: io::Error) -> Problem {
    Problem::with("permission_failed", e)
}
