//! Finds conversations across all accounts, in the list and the transcripts agy
//! keeps. Only reads, and nothing leaves this computer.
//!
//! agy's list also has a table for searching the full text, but agy leaves it empty.

use std::fs::File;
use std::io::{BufRead, BufReader};
use std::num::NonZero;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Mutex;
use std::thread;
use std::time::Duration;

use memchr::memmem;
use rusqlite::{Connection, OpenFlags};
use serde::{Deserialize, Serialize};

use crate::model::Account;
use crate::talks::Place;

/// More than anybody reads through.
const LIMIT: usize = 50;
/// Letters shown before and after what was found.
const AROUND: usize = 40;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Found {
    pub account_id: String,
    pub conversation_id: String,
    pub place: Place,
    pub title: String,
    pub folder: Option<String>,
    /// As agy saves it, such as "2026-12-22 18:30:52+00:00".
    pub changed: String,
    /// The text around the match, split so that the match can be shown.
    pub snippet: Option<[String; 3]>,
}

/// `over` is asked now and then whether anybody still waits. What was found until then is
/// given back.
pub fn search(accounts: &[(Account, PathBuf)], text: &str, over: &dyn Fn() -> bool) -> Vec<Found> {
    let words: Vec<String> = text.split_whitespace().map(str::to_lowercase).collect();
    if words.is_empty() {
        return Vec::new();
    }
    let mut all: Vec<Candidate> = accounts
        .iter()
        // An account without conversations, or with a list this version doesn't
        // understand, doesn't keep the others from being searched.
        .flat_map(|(account, home)| {
            Place::ALL
                .into_iter()
                .flat_map(|place| list(&account.id, home, place).unwrap_or_default())
        })
        .collect();
    all.sort_by(|a, b| b.found.changed.cmp(&a.found.changed));
    look_through(all, &words, over)
}

/// A conversation that may have the words, with the folder of its transcript.
struct Candidate {
    found: Found,
    folder: PathBuf,
}

/// The newest conversations with the words. Several are read at once, because most of the
/// time is spent on taking lines apart.
fn look_through(all: Vec<Candidate>, words: &[String], over: &dyn Fn() -> bool) -> Vec<Found> {
    let threads = thread::available_parallelism().map_or(2, NonZero::get);
    // The rest of the computer has something to do as well.
    let threads = (threads / 2).clamp(1, 4);
    let mut found = Vec::new();
    let mut rest = all.into_iter();
    while found.len() < LIMIT && !over() {
        let part: Vec<Candidate> = rest.by_ref().take(threads * 4).collect();
        if part.is_empty() {
            break;
        }
        let snippets = Mutex::new(vec![None; part.len()]);
        let next = AtomicUsize::new(0);
        thread::scope(|scope| {
            for _ in 0..threads {
                scope.spawn(|| {
                    while let Some((i, one)) = {
                        let i = next.fetch_add(1, Ordering::Relaxed);
                        part.get(i).map(|one| (i, one))
                    } {
                        let snippet = look(&one.folder, &one.found.title, words);
                        snippets.lock().unwrap()[i] = snippet;
                    }
                });
            }
        });
        let snippets = snippets.into_inner().unwrap();
        found.extend(part.into_iter().zip(snippets).filter_map(|(one, snippet)| {
            Some(Found {
                snippet: snippet?,
                ..one.found
            })
        }));
    }
    found.truncate(LIMIT);
    found
}

fn list(account: &str, home: &Path, place: Place) -> rusqlite::Result<Vec<Candidate>> {
    let files = home.join(place.data());
    let db = Connection::open_with_flags(
        files.join("conversation_summaries.db"),
        OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_NO_MUTEX,
    )?;
    db.busy_timeout(Duration::from_secs(5))?;
    // Conversations agents have with each other can't be opened.
    let mut query = db.prepare(
        "select conversation_id, coalesce(nullif(title, ''), preview), workspace_uris,
                last_modified_time
         from conversation_summaries where nesting_depth = 0",
    )?;
    let mut rows = query.query([])?;
    let mut all = Vec::new();
    while let Some(row) = rows.next()? {
        let id: String = row.get(0)?;
        // Transcripts stay behind when a conversation is deleted.
        if uuid::Uuid::parse_str(&id).is_err()
            || !files.join(format!("conversations/{id}.db")).is_file()
        {
            continue;
        }
        let folders: String = row.get(2)?;
        all.push(Candidate {
            folder: files.join("brain").join(&id),
            found: Found {
                account_id: account.to_owned(),
                conversation_id: id,
                place,
                title: row.get(1)?,
                folder: folder(&folders),
                changed: row.get(3)?,
                snippet: None,
            },
        });
    }
    Ok(all)
}

#[derive(Deserialize)]
struct Step {
    #[serde(rename = "type")]
    kind: String,
    content: Option<String>,
}

/// Whether the title and the messages have all the words. The snippet is from the
/// message with the most of them; there is none if only the title has any.
#[allow(clippy::option_option)]
fn look(folder: &Path, title: &str, words: &[String]) -> Option<Option<[String; 3]>> {
    let has = |text: &str| -> Vec<bool> {
        let text = text.to_lowercase();
        words.iter().map(|word| text.contains(word)).collect()
    };
    let mut all = has(title);
    let mut best: (usize, Option<String>) = (0, None);
    let logs = folder.join(".system_generated/logs");
    // The other one leaves out parts of long messages.
    let file = File::open(logs.join("transcript_full.jsonl"))
        .or_else(|_| File::open(logs.join("transcript.jsonl")));
    if let Ok(file) = file {
        let mut file = BufReader::with_capacity(256 * 1024, file);
        let mut line = Vec::new();
        while file.read_until(b'\n', &mut line).is_ok_and(|read| read > 0) {
            let step = may_be_message(&line)
                .then(|| serde_json::from_slice::<Step>(&line).ok())
                .flatten();
            line.clear();
            let Some(step) = step else {
                continue;
            };
            let text = match (step.kind.as_str(), &step.content) {
                ("USER_INPUT", Some(text)) => written(text),
                ("PLANNER_RESPONSE", Some(text)) => text,
                _ => continue,
            };
            let here = has(text);
            let count = here.iter().filter(|h| **h).count();
            if count > best.0 {
                best = (count, Some(text.to_owned()));
            }
            all.iter_mut().zip(here).for_each(|(a, h)| *a |= h);
        }
    }
    all.iter()
        .all(|a| *a)
        .then(|| best.1.and_then(|text| snippet(&text, words)))
}

/// Whether a line of a transcript has to be taken apart. What tools gave back can be long,
/// and nobody remembers it.
fn may_be_message(line: &[u8]) -> bool {
    const KIND: &[u8] = b"\"type\":\"";
    // agy writes it near the beginning. A quote inside of a text has a backslash, so this
    // can't be part of one.
    let start = &line[..line.len().min(200)];
    memmem::find(start, KIND).is_none_or(|at| {
        let kind = &line[at + KIND.len()..];
        kind.starts_with(b"USER_INPUT\"") || kind.starts_with(b"PLANNER_RESPONSE\"")
    })
}

/// What the user wrote, without what agy adds to it.
pub fn written(text: &str) -> &str {
    text.split_once("<USER_REQUEST>")
        .and_then(|(_, rest)| rest.split_once("</USER_REQUEST>"))
        .map_or(text, |(text, _)| text)
        .trim()
}

/// The first folder of a list like `["file:///home/user-u7/work"]`.
pub fn folder(list: &str) -> Option<String> {
    let first = serde_json::from_str::<Vec<String>>(list)
        .ok()?
        .into_iter()
        .next()?;
    let path = url::Url::parse(&first).ok()?.to_file_path().ok()?;
    Some(path.to_string_lossy().into_owned())
}

fn snippet(text: &str, words: &[String]) -> Option<[String; 3]> {
    let letters: Vec<char> = text.chars().collect();
    // Letter by letter, because lower case can have another length.
    let lower: Vec<char> = letters
        .iter()
        .map(|c| c.to_lowercase().next().unwrap_or(*c))
        .collect();
    let (start, length) = words.iter().find_map(|word| {
        let word: Vec<char> = word.chars().collect();
        let at = lower.windows(word.len()).position(|part| part == word)?;
        Some((at, word.len()))
    })?;
    let end = start + length;
    let (from, to) = (
        start.saturating_sub(AROUND),
        (end + AROUND * 2).min(letters.len()),
    );
    let part = |range: std::ops::Range<usize>| {
        letters[range]
            .iter()
            .map(|c| if c.is_whitespace() { ' ' } else { *c })
            .collect::<String>()
    };
    let before = if from > 0 { "…" } else { "" };
    let after = if to < letters.len() { "…" } else { "" };
    Some([
        format!("{before}{}", part(from..start)),
        part(start..end),
        format!("{}{after}", part(end..to)),
    ])
}
