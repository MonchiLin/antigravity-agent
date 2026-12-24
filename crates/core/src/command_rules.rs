//! Rules about commands on Windows, where agy compares them with the whole line. There
//! `git push` doesn't cover `git push origin`, so forbidding it would do nothing.
//!
//! What the user writes becomes a pattern that does what the rule does on other systems.
//! "Never" and "ask first" find the command anywhere in the line. "Allow" takes a line only
//! if nothing in it can run something else.

use serde::Serialize;

use crate::permissions::Effect;

const REGEX: &str = "regex:";
/// These mean something else in a pattern. It is written for Go, which knows no lookahead.
const SPECIAL: &str = r"\.+*?()|[]{}^$";

/// The end of another command or a shell that gets this one, then perhaps a folder.
const BEFORE: &str =
    r#"(?is)(.*([;&|({\n]|\$\w+\s*=|\s[-/]c(ommand)?\s))?\s*(["']([^"'\n]*[\\/])?|[^\s"']*[\\/])?"#;
const ENDING: &str = r"(\.(exe|cmd|bat|ps1))?";
/// Between two words there can be options, such as in `git -C folder push`.
const OPTIONS: &str = r#"(\s+-\S+(\s+("[^"\n]*"|'[^'\n]*'|[^\s"'-]\S*))?)*\s+"#;
const AFTER: &str = r"([^\w-].*)?";

/// No signs that end a command, start another one inside of it or write to a file.
const HARMLESS: &str = r"( [^;&|<>`$(){}\r\n]*)?";
/// What this app suggested to write until 2.1.
const SUGGESTED: &str = "( .*)?";

/// Why a rule does less or more than it seems to.
#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Flaw {
    /// Only counts when nothing comes after it.
    Exact,
    /// Only looks at the start of the line.
    Start,
}

/// Whether this is a command the way a user writes it.
pub fn is_plain(command: &str) -> bool {
    command != "*" && !command.starts_with(REGEX)
}

/// What agy needs to be told for the command.
pub fn pattern(effect: Effect, command: &str) -> String {
    let mut words = command.split_whitespace().map(escape);
    let first = words.next().unwrap_or_default();
    let mut text = if effect == Effect::Allow {
        format!("{REGEX}(?i:{first}){ENDING}")
    } else {
        format!("{REGEX}{BEFORE}{first}{ENDING}[\"']?")
    };
    for word in words {
        text += if effect == Effect::Allow {
            " +"
        } else {
            OPTIONS
        };
        text += &word;
    }
    text + if effect == Effect::Allow {
        HARMLESS
    } else {
        AFTER
    }
}

/// The command that such a pattern was made from.
pub fn written(effect: Effect, pattern: &str) -> Option<String> {
    let text = pattern.strip_prefix(REGEX)?;
    let (first, rest, between) = if effect == Effect::Allow {
        let text = text.strip_prefix("(?i:")?.strip_suffix(HARMLESS)?;
        let (first, rest) = text.split_once(&format!("){ENDING}"))?;
        (first, rest, " +")
    } else {
        let text = text.strip_prefix(BEFORE)?.strip_suffix(AFTER)?;
        let (first, rest) = text.split_once(&format!("{ENDING}[\"']?"))?;
        (first, rest, OPTIONS)
    };
    let words: Vec<String> = std::iter::once(first)
        .chain(rest.split(between).skip(1))
        .map(plain)
        .collect();
    let command = words.join(" ");
    // Something that only looks like one of these is left alone.
    (self::pattern(effect, &command) == pattern).then_some(command)
}

/// All ways in which the command may be in the lists.
pub fn forms(command: &str) -> [String; 4] {
    [
        command.to_owned(),
        format!("{REGEX}{command}{SUGGESTED}"),
        pattern(Effect::Allow, command),
        pattern(Effect::Deny, command),
    ]
}

/// What is wrong with a rule, and the command it is about.
pub fn flaw(command: &str) -> Option<(Flaw, &str)> {
    if is_plain(command) {
        return Some((Flaw::Exact, command));
    }
    let start = command.strip_prefix(REGEX)?.strip_suffix(SUGGESTED)?;
    let simple = !start.is_empty() && !start.contains(|c| SPECIAL.contains(c));
    simple.then_some((Flaw::Start, start))
}

fn escape(word: &str) -> String {
    let mut text = String::new();
    for c in word.chars() {
        if SPECIAL.contains(c) {
            text.push('\\');
        }
        text.push(c);
    }
    text
}

fn plain(word: &str) -> String {
    let mut text = String::new();
    let mut all = word.chars();
    while let Some(c) = all.next() {
        text.extend(if c == '\\' { all.next() } else { Some(c) });
    }
    text
}
