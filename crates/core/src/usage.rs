//! Adds up the tokens agy and the desktop app write into their transcripts. Only
//! reads, and nothing leaves this computer.

use std::collections::{BTreeMap, HashMap};
use std::fs::{self, File, OpenOptions};
use std::io::{self, BufRead, BufReader, Write};
use std::path::{Path, PathBuf};
use std::sync::{Arc, LazyLock, Mutex};
use std::time::{SystemTime, UNIX_EPOCH};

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
    /// What a helper used counts for the conversation that started it.
    pub conversation_id: String,
    pub helper: bool,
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

/// In the account's folder, so it goes away together with the account.
const DELETED: &str = "usage-of-deleted.jsonl";

/// What a deleted conversation used. No title and no text.
#[derive(Serialize, Deserialize)]
struct Deleted {
    id: String,
    folder: Option<String>,
    starter: Option<String>,
    since: i64,
    answers: Vec<Tokens>,
}

/// Saves what these conversations of the terminal used, before their transcripts are
/// deleted. One that is saved twice still counts once.
pub fn keep(home: &Path, ids: &[String]) -> io::Result<()> {
    let data = home.join(Place::Terminal.data());
    let mut folders: HashMap<String, String> = talks::folders(&data)
        .unwrap_or_default()
        .into_iter()
        .collect();
    let mut starters: HashMap<String, String> = talks::starters(&data)
        .unwrap_or_default()
        .into_iter()
        .collect();
    let mut text = String::new();
    for id in ids {
        let folder = data.join("brain").join(id);
        let answers = read(&folder);
        if answers.is_empty() {
            continue;
        }
        let deleted = Deleted {
            folder: folders.remove(id),
            starter: starters.remove(id),
            since: made(&folder),
            answers: answers.to_vec(),
            id: id.clone(),
        };
        text += &serde_json::to_string(&deleted)?;
        text.push('\n');
    }
    if text.is_empty() {
        return Ok(());
    }
    let mut file = OpenOptions::new()
        .create(true)
        .append(true)
        .open(home.join(DELETED))?;
    file.write_all(text.as_bytes())?;
    file.sync_all()
}

/// Those of an account, given the folder of one of its places.
fn deleted(data: &Path) -> Vec<Deleted> {
    let home = data
        .ancestors()
        .nth(Path::new(Place::Terminal.data()).components().count());
    home.and_then(|home| fs::read_to_string(home.join(DELETED)).ok())
        .unwrap_or_default()
        .lines()
        .filter_map(|line| serde_json::from_str(line).ok())
        .collect()
}

/// One answer, and the copy of the conversation it is counted for.
struct Counted {
    owner: usize,
    since: i64,
    answer: Tokens,
}

/// What is needed of an answer.
#[derive(Clone, Serialize, Deserialize)]
struct Tokens {
    at: i64,
    step: u64,
    model: String,
    input: u64,
    cached: u64,
    output: u64,
}

/// Where conversations are that don't belong to an account of this app. The transcripts
/// don't say which Google account it was.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Other {
    /// The user's own Antigravity.
    Own,
    T3Code,
    Orca,
}

impl Other {
    pub const ALL: [Self; 3] = [Self::Own, Self::T3Code, Self::Orca];

    /// Stands where the id of an account would be.
    pub fn id(self) -> &'static str {
        match self {
            Self::Own => "other:own",
            Self::T3Code => "other:t3code",
            Self::Orca => "other:orca",
        }
    }

    /// The folders with conversations of its own.
    fn places(self, real_home: &Path) -> Vec<PathBuf> {
        let below = |folder: PathBuf| -> Vec<PathBuf> {
            let entries = fs::read_dir(folder).into_iter().flatten().flatten();
            entries.map(|entry| entry.path()).collect()
        };
        match self {
            Self::Own => Place::ALL
                .iter()
                .map(|p| real_home.join(p.data()))
                .collect(),
            // One for each of its Antigravity accounts.
            Self::T3Code => below(real_home.join(".t3/userdata/providers/antigravity"))
                .into_iter()
                .map(|folder| folder.join("antigravity-acp"))
                .collect(),
            // One for each conversation.
            Self::Orca => {
                let data = if cfg!(windows) {
                    "AppData/Roaming/orca"
                } else if cfg!(target_os = "macos") {
                    "Library/Application Support/orca"
                } else {
                    ".config/orca"
                };
                below(real_home.join(data).join("agy-sessions"))
            }
        }
    }
}

pub fn usage(accounts: &[(String, PathBuf)]) -> Vec<Used> {
    let places = accounts.iter().flat_map(|(id, home)| {
        Place::ALL
            .iter()
            .map(move |place| (id.clone(), home.join(place.data())))
    });
    count(places.collect())
}

/// The same, with the conversations of other programs. One that is in an account as well
/// counts for the account.
pub fn usage_everywhere(accounts: &[(String, PathBuf)], real_home: &Path) -> Vec<Used> {
    let mut places: Vec<(String, PathBuf)> = Vec::new();
    for (id, home) in accounts {
        places.extend(Place::ALL.iter().map(|p| (id.clone(), home.join(p.data()))));
    }
    for other in Other::ALL {
        let found = other.places(real_home).into_iter();
        places.extend(found.map(|folder| (other.id().to_owned(), folder)));
    }
    count(places)
}

fn count(places: Vec<(String, PathBuf)>) -> Vec<Used> {
    // Switching accounts copies the conversation, so an answer can be in several.
    let mut answers: HashMap<(String, u64, i64), Counted> = HashMap::new();
    let mut folders: HashMap<String, String> = HashMap::new();
    let mut starters: HashMap<String, String> = HashMap::new();
    let is_other = |i: usize| places[i].0.starts_with("other:");
    for (owner, (_, data)) in places.iter().enumerate() {
        for (id, folder) in talks::folders(data).unwrap_or_default() {
            folders.entry(id).or_insert(folder);
        }
        starters.extend(talks::starters(data).unwrap_or_default());
        let mut found: Vec<(String, i64, Arc<[Tokens]>)> = Vec::new();
        for entry in fs::read_dir(data.join("brain"))
            .into_iter()
            .flatten()
            .flatten()
        {
            let id = entry.file_name().to_string_lossy().into_owned();
            found.push((id, made(&entry.path()), read(&entry.path())));
        }
        if data.ends_with(Place::Terminal.data()) && !is_other(owner) {
            for gone in deleted(data) {
                if let Some(folder) = gone.folder {
                    folders.entry(gone.id.clone()).or_insert(folder);
                }
                if let Some(starter) = gone.starter {
                    starters.entry(gone.id.clone()).or_insert(starter);
                }
                found.push((gone.id, gone.since, gone.answers.into()));
            }
        }
        for (id, since, tokens) in found {
            for answer in tokens.iter() {
                let at = answer.at;
                let new = Counted {
                    owner,
                    since,
                    answer: answer.clone(),
                };
                answers
                    .entry((id.clone(), answer.step, at))
                    .and_modify(|old| {
                        let better = match (is_other(owner), is_other(old.owner)) {
                            (true, false) => false,
                            (false, true) => true,
                            _ => better(new.since, old.since, at),
                        };
                        if better {
                            old.owner = owner;
                            old.since = since;
                        }
                    })
                    .or_insert(new);
            }
        }
    }

    let mut sums: BTreeMap<(i64, &str, String, bool, String), [u64; 3]> = BTreeMap::new();
    for ((conversation, _, at), counted) in answers {
        let answer = counted.answer;
        let quarter = at - at.rem_euclid(QUARTER);
        let owner = places[counted.owner].0.as_str();
        let first = first(&starters, &conversation);
        let helper = first != conversation;
        // Where the user began counts, even if a helper worked in another folder.
        let sum = sums
            .entry((quarter, owner, first.to_owned(), helper, answer.model))
            .or_default();
        sum[0] += answer.input;
        sum[1] += answer.cached;
        sum[2] += answer.output;
    }
    sums.into_iter()
        .map(
            |((at, owner, conversation, helper, model), [input, cached, output])| Used {
                account_id: owner.to_owned(),
                folder: folders.get(&conversation).cloned(),
                conversation_id: conversation,
                helper,
                model,
                at,
                input,
                cached,
                output,
            },
        )
        .collect()
}

/// The conversation of the user behind this one. Helpers can have helpers.
fn first<'a>(starters: &'a HashMap<String, String>, conversation: &'a str) -> &'a str {
    let mut at = conversation;
    // Never more steps than there are, in case the list goes round in a circle.
    for _ in 0..=starters.len() {
        match starters.get(at) {
            Some(starter) => at = starter,
            None => return at,
        }
    }
    conversation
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

/// What a transcript said when it had this size and time. Most of them never change
/// again, and reading hundreds of them takes seconds.
type Known = HashMap<PathBuf, ((u64, Option<SystemTime>), Arc<[Tokens]>)>;
static KNOWN: LazyLock<Mutex<Known>> = LazyLock::new(Mutex::default);

fn read(folder: &Path) -> Arc<[Tokens]> {
    let logs = folder.join(".system_generated/logs");
    let found = ["transcript_full.jsonl", "transcript.jsonl"]
        .iter()
        .find_map(|name| {
            let path = logs.join(name);
            let file = File::open(&path).ok()?;
            let meta = file.metadata().ok()?;
            Some((path, file, (meta.len(), meta.modified().ok())))
        });
    let Some((path, file, stamp)) = found else {
        return Arc::from([]);
    };
    let known = |all: &Known| {
        all.get(&path)
            .filter(|(old, _)| *old == stamp)
            .map(|(_, tokens)| tokens.clone())
    };
    if let Some(tokens) = known(&KNOWN.lock().unwrap()) {
        return tokens;
    }
    let tokens: Arc<[Tokens]> = answers(file).into();
    KNOWN.lock().unwrap().insert(path, (stamp, tokens.clone()));
    tokens
}

fn answers(file: File) -> Vec<Tokens> {
    let mut all = Vec::new();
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
        if let ("PLANNER_RESPONSE", Some(input)) = (answer.kind.as_str(), answer.input_tokens) {
            all.push(Tokens {
                at: at.unix_timestamp(),
                step: answer.step_index,
                model: answer.model,
                input,
                cached: answer.cache_read_tokens,
                output: answer.output_tokens,
            });
        }
    }
    all
}
