//! Adds up the tokens agy and the desktop app write into their transcripts. Only
//! reads, and nothing leaves this computer.

use std::collections::{BTreeMap, HashMap};
use std::fs::{self, File, OpenOptions};
use std::io::{self, BufRead, BufReader, Write};
use std::path::{Path, PathBuf};
use std::sync::{Arc, LazyLock, Mutex};
use std::time::UNIX_EPOCH;

use memchr::memmem;
use rusqlite::Connection;
use serde::{Deserialize, Serialize};
use time::format_description::well_known::Rfc3339;
use time::OffsetDateTime;

use crate::prices::{self, Quote, TokensInput, STANDARD_TIER};
use crate::talks::{self, Place};
use crate::tasks::{self, Stamp};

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
    /// Tokens written to cache, when recorded by agy.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cache_write: Option<u64>,
    pub output: u64,
    /// Billing tier used for pricing.
    pub tier: String,
    /// API-equivalent cost, cache read savings, effective dates, and missing items.
    pub quote: Quote,
    /// The answers agy saved the times of. The numbers below are only about them.
    pub timed: u64,
    /// Until the first token came, all together, in milliseconds.
    pub waited: u64,
    /// Until the answers were complete, all together, in milliseconds.
    pub took: u64,
    pub timed_output: u64,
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
    #[serde(default, alias = "cache_creation_input_tokens")]
    cache_write_tokens: Option<u64>,
    #[serde(default)]
    output_tokens: u64,
}

/// In the account's folder.
const DELETED: &str = "usage-of-deleted.jsonl";

/// Stands for all accounts that were removed.
pub const REMOVED: &str = "removed";

/// Has nothing but the numbers of removed accounts, in the same place as an account has
/// those of deleted conversations.
fn removed_home(root: &Path) -> PathBuf {
    root.join("removed-accounts")
}

/// What an account used, as it is saved for removed ones.
pub fn of_account(home: &Path) -> io::Result<String> {
    let mut text = fs::read_to_string(home.join(DELETED)).unwrap_or_default();
    if !text.is_empty() && !text.ends_with('\n') {
        text.push('\n');
    }
    for place in Place::ALL {
        let data = home.join(place.data());
        let entries = fs::read_dir(data.join("brain")).into_iter().flatten();
        let ids: Vec<String> = entries
            .flatten()
            .map(|entry| entry.file_name().to_string_lossy().into_owned())
            .collect();
        text += &numbers(&data, &ids)?;
    }
    Ok(text)
}

/// Saves what an account used that is removed now.
pub fn keep_removed(root: &Path, numbers: &str) -> io::Result<()> {
    let target = removed_home(root);
    fs::create_dir_all(&target)?;
    append(&target, numbers)
}

/// Deletes the numbers of removed accounts.
pub fn forget_removed(root: &Path) -> io::Result<()> {
    match fs::remove_dir_all(removed_home(root)) {
        Err(e) if e.kind() != io::ErrorKind::NotFound => Err(e),
        _ => Ok(()),
    }
}

/// What a deleted conversation used. No title and no text.
#[derive(Serialize, Deserialize)]
struct Deleted {
    id: String,
    folder: Option<String>,
    starter: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    asked_in: Option<String>,
    since: i64,
    /// Earlier versions didn't save it.
    #[serde(default)]
    began: Option<i64>,
    answers: Vec<Tokens>,
}

/// Saves what these conversations of the terminal used, before their transcripts are
/// deleted. One that is saved twice still counts once.
pub fn keep(home: &Path, ids: &[String]) -> io::Result<()> {
    append(home, &numbers(&home.join(Place::Terminal.data()), ids)?)
}

/// A line for each of these conversations that used something.
fn numbers(data: &Path, ids: &[String]) -> io::Result<String> {
    let mut folders: HashMap<String, String> = talks::folders(data)
        .unwrap_or_default()
        .into_iter()
        .collect();
    let mut starters: HashMap<String, String> = talks::starters(data)
        .unwrap_or_default()
        .into_iter()
        .collect();
    let mut text = String::new();
    for id in ids {
        let folder = data.join("brain").join(id);
        let found = read(&folder, true);
        if found.answers.is_empty() {
            continue;
        }
        let deleted = Deleted {
            folder: folders.remove(id),
            starter: starters.remove(id),
            asked_in: found.asked_in,
            since: made(&folder),
            began: Some(found.began),
            answers: found.answers.to_vec(),
            id: id.clone(),
        };
        text += &serde_json::to_string(&deleted)?;
        text.push('\n');
    }
    Ok(text)
}

fn append(home: &Path, text: &str) -> io::Result<()> {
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
    /// When the conversation itself began.
    began: i64,
    answer: Tokens,
}

/// The conversation, the step in it, and when it was.
type Which = (String, u64, i64);
type Answers = HashMap<Which, Counted>;

/// What is needed of an answer.
#[derive(Clone, Serialize, Deserialize)]
struct Tokens {
    at: i64,
    step: u64,
    model: String,
    input: u64,
    cached: u64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    cache_write: Option<u64>,
    output: u64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    times: Option<Times>,
}

/// How long an answer took, in milliseconds.
#[derive(Clone, Copy, Serialize, Deserialize)]
struct Times {
    first_token: u64,
    whole: u64,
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
                let mut all = below(real_home.join(data).join("agy-sessions"));
                // Where it keeps them when its own folder is on another drive.
                all.extend(below(real_home.join(".gemini/sessions")));
                all
            }
        }
    }
}

/// What these accounts used, and those that were removed. `root` is the folder of the app.
pub fn usage(root: &Path, accounts: &[(String, PathBuf)]) -> Vec<Used> {
    let table = prices::table(root);
    count(places(root, accounts), &table)
}

fn places(root: &Path, accounts: &[(String, PathBuf)]) -> Vec<(String, PathBuf)> {
    let removed = (REMOVED.to_owned(), removed_home(root));
    let all = accounts.iter().chain([&removed]).flat_map(|(id, home)| {
        Place::ALL
            .iter()
            .map(move |place| (id.clone(), home.join(place.data())))
    });
    all.collect()
}

/// The same, with the conversations of other programs. One that is in an account as well
/// counts for the account.
pub fn usage_everywhere(
    root: &Path,
    accounts: &[(String, PathBuf)],
    real_home: &Path,
) -> Vec<Used> {
    let mut places = places(root, accounts);
    for other in Other::ALL {
        let found = other.places(real_home).into_iter();
        places.extend(found.map(|folder| (other.id().to_owned(), folder)));
    }
    let table = prices::table(root);
    count(places, &table)
}

#[derive(Default)]
struct BucketSum {
    input: u64,
    cached: u64,
    cache_write: u64,
    all_cache_write: bool,
    has_answers: bool,
    output: u64,
    timed: u64,
    waited: u64,
    took: u64,
    timed_output: u64,
    quote: Quote,
}

fn count(places: Vec<(String, PathBuf)>, table: &prices::Table) -> Vec<Used> {
    // Switching accounts copies the conversation, so an answer can be in several.
    let mut answers: Answers = HashMap::new();
    let mut folders: HashMap<String, String> = HashMap::new();
    let mut starters: HashMap<String, String> = HashMap::new();
    let mut asked_in: HashMap<String, String> = HashMap::new();
    let is_other = |i: usize| places[i].0.starts_with("other:");
    for (owner, (_, data)) in places.iter().enumerate() {
        for (id, folder) in talks::folders(data).unwrap_or_default() {
            folders.entry(id).or_insert(folder);
        }
        starters.extend(talks::starters(data).unwrap_or_default());
        let mut found: Vec<(String, i64, Transcript)> = Vec::new();
        for entry in fs::read_dir(data.join("brain"))
            .into_iter()
            .flatten()
            .flatten()
        {
            let id = entry.file_name().to_string_lossy().into_owned();
            found.push((
                id,
                made(&entry.path()),
                read(&entry.path(), !is_other(owner)),
            ));
        }
        if data.ends_with(Place::Terminal.data()) && !is_other(owner) {
            for gone in deleted(data) {
                if let Some(folder) = gone.folder {
                    folders.entry(gone.id.clone()).or_insert(folder);
                }
                if let Some(starter) = gone.starter {
                    starters.entry(gone.id.clone()).or_insert(starter);
                }
                let read = Transcript {
                    began: gone.began.unwrap_or(gone.since),
                    asked_in: gone.asked_in,
                    answers: gone.answers.into(),
                };
                found.push((gone.id, gone.since, read));
            }
        }
        for (id, since, read) in found {
            if let Some(other) = read.asked_in {
                asked_in.insert(id.clone(), other);
            }
            let began = read.began;
            for answer in read.answers.iter() {
                let at = answer.at;
                let new = Counted {
                    owner,
                    since,
                    began,
                    answer: answer.clone(),
                };
                answers
                    .entry((id.clone(), answer.step, at))
                    .and_modify(|old| {
                        old.answer.times = old.answer.times.or(answer.times);
                        old.began = old.began.min(began);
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

    leave_out_copies(&mut answers);

    let mut sums: BTreeMap<(i64, &str, String, bool, String), BucketSum> = BTreeMap::new();
    for ((conversation, _, at), counted) in answers {
        let answer = counted.answer;
        let quarter = at - at.rem_euclid(QUARTER);
        let owner = places[counted.owner].0.as_str();
        let (first, helper) = first(&starters, &asked_in, &conversation);
        let quote = table.quote(&TokensInput {
            model: &answer.model,
            tier: STANDARD_TIER,
            at: Some(at),
            input: answer.input,
            cached: answer.cached,
            cache_write: answer.cache_write,
            output: answer.output,
        });
        // Where the user began counts, even if a helper worked in another folder.
        let sum = sums
            .entry((quarter, owner, first.to_owned(), helper, answer.model))
            .or_default();
        if !sum.has_answers {
            sum.has_answers = true;
            sum.all_cache_write = true;
        }
        sum.input += answer.input;
        sum.cached += answer.cached;
        match answer.cache_write {
            Some(tokens) => sum.cache_write += tokens,
            None => sum.all_cache_write = false,
        }
        sum.output += answer.output;
        sum.quote.add(&quote);
        if let Some(times) = answer.times {
            sum.timed += 1;
            sum.waited += times.first_token;
            sum.took += times.whole;
            sum.timed_output += answer.output;
        }
    }
    sums.into_iter()
        .map(|((at, owner, conversation, helper, model), sum)| Used {
            account_id: owner.to_owned(),
            folder: folders.get(&conversation).cloned(),
            conversation_id: conversation,
            helper,
            model,
            at,
            input: sum.input,
            cached: sum.cached,
            cache_write: sum.all_cache_write.then_some(sum.cache_write),
            output: sum.output,
            tier: sum
                .quote
                .tier
                .clone()
                .unwrap_or_else(|| STANDARD_TIER.to_owned()),
            quote: sum.quote,
            timed: sum.timed,
            waited: sum.waited,
            took: sum.took,
            timed_output: sum.timed_output,
        })
        .collect()
}

/// Takes out what a fork has from the conversation it was made from. agy can copy the
/// transcript up to there, so these answers are older than the fork. Others that only look
/// the same are answers of their own.
fn leave_out_copies(answers: &mut Answers) {
    type Look<'a> = (u64, i64, &'a str, [u64; 3]);
    let mut alike: HashMap<Look, Vec<(i64, &Which)>> = HashMap::new();
    for (which, Counted { began, answer, .. }) in &*answers {
        let used = [answer.input, answer.cached, answer.output];
        alike
            .entry((answer.step, answer.at, &answer.model, used))
            .or_default()
            .push((*began, which));
    }
    let mut copies: Vec<Which> = Vec::new();
    for ((_, at, ..), mut all) in alike {
        all.sort_unstable();
        // The first one stays, also when the original is gone and only forks are left.
        let copied = all.into_iter().skip(1).filter(|(began, _)| *began > at);
        copies.extend(copied.map(|(_, which)| which.clone()));
    }
    for copy in copies {
        answers.remove(&copy);
    }
}

/// The conversation of the user behind this one, and whether a helper is in between. Helpers
/// can have helpers. A side question is one of the user, like those in the conversation.
fn first<'a>(
    starters: &'a HashMap<String, String>,
    asked_in: &'a HashMap<String, String>,
    conversation: &'a str,
) -> (&'a str, bool) {
    let (mut at, mut helper) = (conversation, false);
    // Never more steps than there are, in case the lists go round in a circle.
    for _ in 0..=starters.len() + asked_in.len() {
        if let Some(other) = asked_in.get(at) {
            at = other;
        } else if let Some(starter) = starters.get(at) {
            (at, helper) = (starter, true);
        } else {
            return (at, helper);
        }
    }
    (conversation, false)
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

/// What a transcript said when it and the database of the conversation were like this.
/// Most of them never change again, and reading hundreds of them takes seconds.
type Known = HashMap<PathBuf, ([Stamp; 3], Transcript)>;
static KNOWN: LazyLock<Mutex<Known>> = LazyLock::new(Mutex::default);

#[derive(Clone)]
struct Transcript {
    /// When the conversation began, in seconds since 1970. For a fork that is when it was made.
    began: i64,
    /// Where it was asked, if it is a side question.
    asked_in: Option<String>,
    answers: Arc<[Tokens]>,
}

/// The answers of a conversation, with their times if it is one of this app's accounts.
/// Reading a database can leave files next to it, which has no place in the folders of
/// other programs. There the folder has to say when the conversation began.
fn read(folder: &Path, own: bool) -> Transcript {
    let logs = folder.join(".system_generated/logs");
    let found = ["transcript_full.jsonl", "transcript.jsonl"]
        .iter()
        .find_map(|name| {
            let path = logs.join(name);
            Some((File::open(&path).ok()?, path))
        });
    let Some((file, path)) = found else {
        return Transcript {
            began: 0,
            asked_in: None,
            answers: Arc::from([]),
        };
    };
    let saved_in = saved_in(folder).filter(|_| own);
    let database = saved_in.map(|(data, id)| data.join(format!("conversations/{id}.db")));
    let [saved, log] = database.as_deref().map(tasks::stamps).unwrap_or_default();
    let stamps = [tasks::stamp(&path), saved, log];
    let known = |all: &Known| {
        all.get(&path)
            .filter(|(old, _)| *old == stamps)
            .map(|(_, read)| read.clone())
    };
    if let Some(read) = known(&KNOWN.lock().unwrap()) {
        return read;
    }
    let mut tokens = answers(file);
    let db = database.and_then(|database| tasks::open(&database).ok());
    if let (false, Some(db)) = (tokens.is_empty(), &db) {
        let times = times(db).unwrap_or_default();
        for answer in &mut tokens {
            // After going back in a conversation, a step can have the number of another one.
            answer.times = times
                .get(&answer.step)
                .filter(|(asked, _)| asked.abs_diff(answer.at) <= 2)
                .map(|(_, times)| *times);
        }
    }
    let began = db.as_ref().and_then(talks::began);
    let read = Transcript {
        began: began.map_or_else(|| made(folder), u64::cast_signed),
        asked_in: db.and_then(|db| talks::asked_in(&db, saved_in?.1)),
        answers: tokens.into(),
    };
    KNOWN.lock().unwrap().insert(path, (stamps, read.clone()));
    read
}

/// The data and the ID of the conversation that has this folder in `brain`.
fn saved_in(folder: &Path) -> Option<(&Path, &str)> {
    let id = folder.file_name()?.to_str()?;
    Some((folder.parent()?.parent()?, id))
}

/// When the answers of a conversation were asked for and how long they took, by their step.
fn times(db: &Connection) -> rusqlite::Result<HashMap<u64, (i64, Times)>> {
    /// agy's number for a step with an answer of the model.
    const ANSWER: u8 = 15;
    let mut query = db.prepare("select idx, metadata from steps where step_type = ?1")?;
    let rows = query.query_map([ANSWER], |row| {
        Ok((row.get::<_, i64>(0)?, row.get::<_, Vec<u8>>(1)?))
    })?;
    Ok(rows
        .flatten()
        .filter_map(|(step, notes)| Some((step.try_into().ok()?, times_in(&notes)?)))
        .collect())
}

/// From the notes agy keeps about a step.
fn times_in(notes: &[u8]) -> Option<(i64, Times)> {
    const ASKED: u64 = 1;
    const FIRST_TOKEN: u64 = 6;
    const COMPLETE: u64 = 7;
    /// The computer was probably asleep in between, or the numbers mean something else.
    const TOO_LONG: u64 = 15 * 60 * 1000;
    let at = |wanted| {
        let time = talks::part(notes, wanted)?;
        // A whole second has no second number.
        let nanos = talks::number(time, 2).unwrap_or(0);
        Some(talks::number(time, 1)?.checked_mul(1000)? + nanos / 1_000_000)
    };
    let (asked, first, complete) = (at(ASKED)?, at(FIRST_TOKEN)?, at(COMPLETE)?);
    let times = Times {
        first_token: first.checked_sub(asked)?,
        whole: complete.checked_sub(asked)?,
    };
    let sound = first <= complete && times.whole > 0 && times.whole <= TOO_LONG;
    sound.then_some(((asked / 1000).cast_signed(), times))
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
                cache_write: answer.cache_write_tokens,
                output: answer.output_tokens,
                times: None,
            });
        }
    }
    all
}
