//! Adds up the tokens agy and the desktop app write into their transcripts. Only
//! reads, and nothing leaves this computer.

use std::collections::{BTreeMap, HashMap};
use std::fs::{self, File};
use std::io::{BufRead, BufReader};
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

use memchr::memmem;
use serde::{Deserialize, Serialize};
use time::format_description::well_known::Rfc3339;
use time::OffsetDateTime;

use crate::talks::{self, Place};

/// All time zones differ by a multiple of this, so the page can make local days.
const QUARTER: i64 = 15 * 60;

/// What one conversation used of one model in a quarter of an hour.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Used {
    pub account_id: String,
    pub conversation_id: String,
    /// Where it took place. Conversations of the desktop app often have none.
    pub folder: Option<String>,
    /// Empty when the transcript doesn't say.
    pub model: String,
    /// When the quarter began, in seconds since 1970.
    pub at: i64,
    /// Without the cached part.
    pub input: u64,
    pub cached: u64,
    pub output: u64,
}

#[derive(Deserialize)]
struct Answer {
    #[serde(rename = "type")]
    kind: String,
    step_index: u64,
    created_at: String,
    #[serde(default)]
    model: String,
    input_tokens: Option<u64>,
    #[serde(default)]
    cache_read_tokens: u64,
    #[serde(default)]
    output_tokens: u64,
}

/// One answer, and the copy of the conversation it is counted for.
struct Counted {
    account: usize,
    since: i64,
    answer: Answer,
}

pub fn usage(accounts: &[(String, PathBuf)]) -> Vec<Used> {
    // Switching accounts copies the conversation, so an answer can be in several.
    let mut answers: HashMap<(String, u64, i64), Counted> = HashMap::new();
    let mut folders: HashMap<String, String> = HashMap::new();
    for (account, (_, home)) in accounts.iter().enumerate() {
        for place in Place::ALL {
            let data = home.join(place.data());
            folders.extend(talks::folders(&data).unwrap_or_default());
            for entry in fs::read_dir(data.join("brain")).into_iter().flatten() {
                let Ok(entry) = entry else { continue };
                let since = made(&entry.path());
                let id = entry.file_name().to_string_lossy().into_owned();
                read(&entry.path(), |at, answer| {
                    let new = Counted {
                        account,
                        since,
                        answer,
                    };
                    answers
                        .entry((id.clone(), new.answer.step_index, at))
                        .and_modify(|old| {
                            if better(new.since, old.since, at) {
                                old.account = account;
                                old.since = since;
                            }
                        })
                        .or_insert(new);
                });
            }
        }
    }

    let mut sums: BTreeMap<(i64, usize, String, String), [u64; 3]> = BTreeMap::new();
    for ((conversation, _, at), counted) in answers {
        let answer = counted.answer;
        let quarter = at - at.rem_euclid(QUARTER);
        let sum = sums
            .entry((quarter, counted.account, conversation, answer.model))
            .or_default();
        sum[0] += answer.input_tokens.unwrap_or(0);
        sum[1] += answer.cache_read_tokens;
        sum[2] += answer.output_tokens;
    }
    sums.into_iter()
        .map(
            |((at, account, conversation, model), [input, cached, output])| Used {
                account_id: accounts[account].0.clone(),
                folder: folders.get(&conversation).cloned(),
                conversation_id: conversation,
                model,
                at,
                input,
                cached,
                output,
            },
        )
        .collect()
}

/// Whether the copy made at `new` is where the answer was written, rather than the one
/// made at `old`: the newest that existed by then. An older copy only has the answer
/// because it was copied back.
fn better(new: i64, old: i64, at: i64) -> bool {
    match (new <= at, old <= at) {
        (true, true) => new > old,
        (new_there, old_there) => new_there && !old_there,
    }
}

/// When the folder was made, or 0 where the disk doesn't remember.
fn made(folder: &Path) -> i64 {
    fs::metadata(folder)
        .and_then(|m| m.created())
        .ok()
        .and_then(|time| time.duration_since(UNIX_EPOCH).ok())
        .map_or(0, |d| d.as_secs().cast_signed())
}

fn read(folder: &Path, mut each: impl FnMut(i64, Answer)) {
    let logs = folder.join(".system_generated/logs");
    let Ok(file) = File::open(logs.join("transcript_full.jsonl"))
        .or_else(|_| File::open(logs.join("transcript.jsonl")))
    else {
        return;
    };
    let tokens = memmem::Finder::new(b"\"input_tokens\"");
    for line in BufReader::new(file).split(b'\n').map_while(Result::ok) {
        // Most lines are something else, and some are very long.
        if tokens.find(&line).is_none() {
            continue;
        }
        let Ok(answer) = serde_json::from_slice::<Answer>(&line) else {
            continue;
        };
        let Ok(at) = OffsetDateTime::parse(&answer.created_at, &Rfc3339) else {
            continue;
        };
        if answer.kind == "PLANNER_RESPONSE" && answer.input_tokens.is_some() {
            each(at.unix_timestamp(), answer);
        }
    }
}
