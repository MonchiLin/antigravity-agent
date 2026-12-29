//! The conversations of all accounts, in the terminal and in the desktop app, and what
//! is in one of them. Only reads, and nothing leaves this computer.

use std::collections::{BTreeMap, HashMap, HashSet, VecDeque};
use std::fmt::Write as _;
use std::fs::{self, File};
use std::io::{BufRead, BufReader, Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::sync::{LazyLock, Mutex};

use rusqlite::{Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use time::format_description::well_known::Rfc3339;
use time::OffsetDateTime;

use crate::model::Problem;
use crate::prices::{self, Quote, TokensInput, STANDARD_TIER};
use crate::search::{folder, written};
use crate::tasks::{failure, last_step, open, stamps, Stamp, WAITING};

/// Longer messages are cut. Nobody reads more than that in a list.
const LONGEST: usize = 20_000;
/// The state agy gives a step that goes on, also in the background.
const GOES_ON: i64 = 2;
/// Files agy writes for itself, not for the user.
const OWN: &str = "/.gemini/";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Place {
    Terminal,
    App,
}

impl Place {
    pub const ALL: [Self; 2] = [Self::Terminal, Self::App];

    pub fn data(self) -> &'static str {
        match self {
            Self::Terminal => ".gemini/antigravity-cli",
            Self::App => ".gemini/antigravity",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum State {
    Idle,
    Working,
    /// It asked the user something.
    Waiting,
}

/// How much of what the model can keep in mind is in use, in tokens.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct Context {
    pub used: u64,
    pub limit: u64,
}

/// One kind of what is in the context, as agy sorts it.
#[derive(Debug, PartialEq, Serialize)]
pub struct Part {
    /// agy's own name for it, such as "Tools".
    pub name: String,
    pub tokens: u64,
    /// The largest single ones, such as one tool. Those of the messages have no useful name.
    pub largest: Vec<(String, u64)>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Talk {
    pub account_id: String,
    pub id: String,
    pub place: Place,
    pub title: String,
    /// The desktop app doesn't always work in a folder.
    pub folder: Option<String>,
    /// As agy saves it, such as "2026-12-22 18:30:52+00:00".
    pub changed: String,
    pub state: State,
    pub context: Option<Context>,
    /// The user archived it in the desktop app or on agy's web page.
    pub archived: bool,
}

/// More than anybody finds again in a list. The oldest make room for new ones, so those
/// of deleted conversations don't pile up.
const PINS: usize = 100;

pub fn pin(pins: &mut Vec<String>, id: &str, pinned: bool) -> crate::model::Result<()> {
    if uuid::Uuid::parse_str(id).is_err() {
        return Err(Problem::new("conversation_gone"));
    }
    pins.retain(|known| known != id);
    if pinned {
        pins.insert(0, id.to_owned());
        pins.truncate(PINS);
    }
    Ok(())
}

/// Gives a conversation these tags. Without any it is forgotten.
pub fn tag(
    all: &mut BTreeMap<String, Vec<String>>,
    id: &str,
    tags: Vec<String>,
) -> crate::model::Result<()> {
    if uuid::Uuid::parse_str(id).is_err() {
        return Err(Problem::new("conversation_gone"));
    }
    let tags = crate::accounts::valid_tags(tags);
    if tags.is_empty() {
        all.remove(id);
    } else {
        all.insert(id.to_owned(), tags);
    }
    Ok(())
}

/// A conversation the user has put away, and when it had been changed last by then. Once it
/// goes on, the time is another one and it is listed again.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Away {
    pub id: String,
    pub changed: String,
}

/// Many more than anybody puts away by hand. The oldest are listed again then.
const AWAY: usize = 5000;

/// Puts these conversations away, or lists them again.
pub fn put_away(all: &mut Vec<Away>, talks: Vec<Away>, away: bool) -> crate::model::Result<()> {
    if talks.iter().any(|t| uuid::Uuid::parse_str(&t.id).is_err()) {
        return Err(Problem::new("conversation_gone"));
    }
    let ids: HashSet<&str> = talks.iter().map(|t| t.id.as_str()).collect();
    all.retain(|known| !ids.contains(known.id.as_str()));
    if away {
        all.splice(0..0, talks);
        all.truncate(AWAY);
    }
    Ok(())
}

/// All conversations, the latest first. One that was copied to another account is
/// only listed where it went on.
///
/// `apps` are the accounts whose desktop app is open.
pub fn list(accounts: &[(String, PathBuf)], apps: &HashSet<String>) -> Vec<Talk> {
    let mut latest: HashMap<String, Talk> = HashMap::new();
    for (account, home) in accounts {
        for place in Place::ALL {
            // Without a list there are no conversations yet.
            for mut talk in one(account, home, place).unwrap_or_default() {
                if place == Place::App && !apps.contains(account) {
                    talk.state = State::Idle;
                }
                match latest.get(&talk.id) {
                    Some(old) if old.changed >= talk.changed => {}
                    _ => {
                        latest.insert(talk.id.clone(), talk);
                    }
                }
            }
        }
    }
    let mut all: Vec<Talk> = latest.into_values().collect();
    all.sort_by(|a, b| b.changed.cmp(&a.changed));
    all
}

fn one(account: &str, home: &Path, place: Place) -> rusqlite::Result<Vec<Talk>> {
    let data = home.join(place.data());
    let db = open(&data.join("conversation_summaries.db"))?;
    // Conversations agents have with each other can't be opened.
    let mut query = db.prepare(&format!(
        "select conversation_id, coalesce(nullif(title, ''), preview), workspace_uris,
                last_modified_time, {}
         from conversation_summaries where nesting_depth = 0",
        works(&db)
    ))?;
    let rows = query.query_map([], |row| {
        Ok((
            row.get::<_, String>(0)?,
            row.get::<_, Option<String>>(1)?.unwrap_or_default(),
            row.get::<_, Option<String>>(2)?.unwrap_or_default(),
            row.get::<_, String>(3)?,
            row.get::<_, bool>(4)?,
        ))
    })?;
    Ok(rows
        .flatten()
        .filter_map(|(id, title, folders, changed, works)| {
            // The app also lists those of the terminal, and those that were deleted.
            // The ID becomes part of a path.
            if uuid::Uuid::parse_str(&id).is_err() {
                return None;
            }
            let file = data.join(format!("conversations/{id}.db"));
            if !file.is_file() {
                return None;
            }
            let state = if !works || (place == Place::Terminal && !is_open(&data, &id)) {
                State::Idle
            } else if asking(&data, &id).is_some() {
                State::Waiting
            } else {
                State::Working
            };
            Some(Talk {
                account_id: account.to_owned(),
                context: context_in(&file),
                archived: is_archived(&data, &id),
                id,
                place,
                title,
                folder: folder(&folders),
                changed,
                state,
            })
        })
        .collect())
}

/// agy's list of conversations doesn't say this, only its notes about each of them do.
fn is_archived(data: &Path, id: &str) -> bool {
    std::fs::read_to_string(data.join(format!("annotations/{id}.pbtxt")))
        .is_ok_and(|notes| says_archived(&notes))
}

/// The notes are a protobuf message as text, such as `title:"x"  archived:true`.
fn says_archived(notes: &str) -> bool {
    let (mut quoted, mut escaped) = (false, false);
    // A title can say anything.
    let fields: String = notes
        .chars()
        .filter(|c| {
            let hidden = quoted || *c == '"';
            if escaped {
                escaped = false;
            } else if quoted && *c == '\\' {
                escaped = true;
            } else if *c == '"' {
                quoted = !quoted;
            }
            !hidden
        })
        .collect();
    let mut words = fields
        .split(|c: char| c == ':' || c.is_whitespace())
        .filter(|word| !word.is_empty());
    words.any(|word| word == "archived") && words.next() == Some("true")
}

/// When something last happened in a conversation of this folder, in seconds since 1970.
pub fn last_change(data: &Path) -> Option<u64> {
    let db = open(&data.join("conversation_summaries.db")).ok()?;
    let at: Option<i64> = db
        .query_row(
            "select max(cast(strftime('%s', last_modified_time) as integer))
             from conversation_summaries",
            [],
            |row| row.get(0),
        )
        .ok()?;
    at?.try_into().ok()
}

/// The folder of each conversation, also of those that were deleted.
pub fn folders(data: &Path) -> rusqlite::Result<Vec<(String, String)>> {
    let db = open(&data.join("conversation_summaries.db"))?;
    let mut query =
        db.prepare("select conversation_id, workspace_uris from conversation_summaries")?;
    let rows = query.query_map([], |row| {
        let folders = row.get::<_, Option<String>>(1)?.unwrap_or_default();
        Ok((row.get(0)?, folder(&folders)))
    })?;
    Ok(rows
        .flatten()
        .filter_map(|(id, folder)| Some((id, folder?)))
        .collect())
}

/// All that agy lists, helpers included.
pub fn ids(data: &Path) -> rusqlite::Result<Vec<String>> {
    let db = open(&data.join("conversation_summaries.db"))?;
    let mut query = db.prepare("select conversation_id from conversation_summaries")?;
    let rows = query.query_map([], |row| row.get(0))?;
    rows.collect()
}

/// Whether agy is at work on a conversation, as a condition for its list of them. After its
/// answer it can go on in the background, with commands, timers and subagents, and answers
/// again when they are done. It leaves out what is meant to stay, such as a dev server.
pub fn works(db: &Connection) -> &'static str {
    // An account that wasn't opened for long can have a list without it.
    let list = "conversation_summaries";
    if db
        .column_exists(None, list, "not_fully_idle")
        .unwrap_or(false)
    {
        "(status = 'CASCADE_RUN_STATUS_RUNNING' or not_fully_idle)"
    } else {
        "(status = 'CASCADE_RUN_STATUS_RUNNING')"
    }
}

/// The conversations of the subagents that are at work for this one, the latest first. Those
/// that ended together with agy stay "running" in its list for good, so one only counts if it
/// was started, or did something, since agy was asked last.
pub fn at_work(data: &Path, id: &str) -> rusqlite::Result<Vec<String>> {
    let db = open(&data.join("conversation_summaries.db"))?;
    let mut query = db.prepare(&format!(
        "with recursive helpers(id) as (
             select ?1
             union
             select conversation_id from conversation_summaries
             join helpers on parent_conversation_id = id
         )
         select conversation_id, last_modified_time >= asked,
                coalesce(cast(strftime('%s', asked) as integer), 0)
         from conversation_summaries join helpers on conversation_id = id
         join (select last_user_input_time as asked from conversation_summaries
               where conversation_id = ?1)
         where id <> ?1 and {}
         order by last_modified_time desc",
        works(&db)
    ))?;
    let rows = query.query_map([id], |row| {
        Ok((
            row.get::<_, String>(0)?,
            row.get::<_, bool>(1)?,
            row.get::<_, i64>(2)?.cast_unsigned(),
        ))
    })?;
    Ok(rows
        .flatten()
        // It becomes part of a path.
        .filter(|(id, ..)| uuid::Uuid::parse_str(id).is_ok())
        // Before its first answer the list has no time for it.
        .filter(|(id, changed, asked)| *changed || started(data, id) >= Some(*asked))
        .map(|(id, ..)| id)
        .collect())
}

/// What agy saves about a conversation as a whole.
fn about(data: &Path, id: &str) -> Option<Vec<u8>> {
    about_in(&open(&data.join(format!("conversations/{id}.db"))).ok()?)
}

fn about_in(db: &Connection) -> Option<Vec<u8>> {
    db.query_row("select data from trajectory_metadata_blob", [], |row| {
        row.get(0)
    })
    .ok()
}

/// When a conversation began, in seconds since 1970. For a fork that is when it was made.
fn started(data: &Path, id: &str) -> Option<u64> {
    began(&open(&data.join(format!("conversations/{id}.db"))).ok()?)
}

/// The same, from the database of the conversation.
pub fn began(db: &Connection) -> Option<u64> {
    number(part(&about_in(db)?, 2)?, 1)
}

/// The conversation in which agy waits for the user: this one, or that of a subagent.
pub fn asking(data: &Path, id: &str) -> Option<String> {
    let waits = |id: &String| last_step(data, id) == Some(WAITING);
    Some(id.to_owned())
        .filter(waits)
        .or_else(|| at_work(data, id).ok()?.into_iter().find(waits))
}

/// Which conversation started each helper. Older versions of agy don't say.
pub fn starters(data: &Path) -> rusqlite::Result<Vec<(String, String)>> {
    let db = open(&data.join("conversation_summaries.db"))?;
    let mut query = db.prepare(
        "select conversation_id, parent_conversation_id from conversation_summaries
         where parent_conversation_id <> ''",
    )?;
    let rows = query.query_map([], |row| Ok((row.get(0)?, row.get(1)?)))?;
    Ok(rows.flatten().collect())
}

/// In which conversation each side question was asked. agy saves such a question as a
/// conversation of its own, and leaves it out of its list.
pub fn side_questions(data: &Path) -> rusqlite::Result<Vec<(String, String)>> {
    let listed: HashSet<String> = ids(data)?.into_iter().collect();
    Ok(fs::read_dir(data.join("conversations"))
        .into_iter()
        .flatten()
        .flatten()
        .filter_map(|entry| {
            let name = entry.file_name().into_string().ok()?;
            let id = name
                .strip_suffix(".db")
                .filter(|id| !listed.contains(*id))?;
            let db = open(&entry.path()).ok()?;
            Some((id.to_owned(), asked_in(&db, id)?))
        })
        .collect())
}

/// The conversation a side question was asked in. None if this isn't one.
pub fn asked_in(db: &Connection, id: &str) -> Option<String> {
    /// agy's number for them.
    const SIDE_QUESTION: i64 = 22;
    let mut query = db
        // One that was asked in a fork names the original as well. The last is the closest.
        .prepare(
            "select data from parent_references
             where (select trajectory_type from trajectory_meta) = ?1 order by idx desc",
        )
        .ok()?;
    let mut rows = query.query([SIDE_QUESTION]).ok()?;
    while let Some(row) = rows.next().ok()? {
        let from: Vec<u8> = row.get(0).ok()?;
        let from = part(&from, 6).and_then(|from| std::str::from_utf8(from).ok());
        // It can name itself, after the user went back in it.
        if let Some(from) = from.filter(|from| *from != id && uuid::Uuid::parse_str(from).is_ok()) {
            return Some(from.to_owned());
        }
    }
    None
}

/// Whether agy has a conversation of the terminal open. One that was ended while it
/// worked stays "running" in the list for good.
pub fn is_open(data: &Path, id: &str) -> bool {
    File::open(data.join(format!("presence/{id}.lock"))).is_ok_and(|file| is_locked(&file))
}

/// The file stays behind, but nobody can read it while agy has it locked.
#[cfg(windows)]
fn is_locked(mut file: &File) -> bool {
    file.read(&mut [0]).is_err()
}

/// Only used while agy should be at work, so agy never finds the lock taken.
#[cfg(unix)]
fn is_locked(file: &File) -> bool {
    use std::os::fd::AsRawFd;
    // SAFETY: the file is open. Closing it gives the lock back.
    unsafe { libc::flock(file.as_raw_fd(), libc::LOCK_SH | libc::LOCK_NB) != 0 }
}

/// The context of each conversation when the files of its database were like this. Few of
/// them change, and opening hundreds of databases takes half a second.
type Known = HashMap<PathBuf, ([Stamp; 2], Option<Context>)>;
static KNOWN: LazyLock<Mutex<Known>> = LazyLock::new(Mutex::default);

fn context_in(database: &Path) -> Option<Context> {
    // Taken first, so what is written while reading is noticed the next time.
    let now = stamps(database);
    if let Some((then, context)) = KNOWN.lock().unwrap().get(database) {
        if *then == now {
            return *context;
        }
    }
    // One that can't be read may only be busy, so nothing is remembered about it.
    let notes = open(database).and_then(|db| notes(&db)).ok()?;
    let context = notes.as_deref().and_then(context);
    KNOWN
        .lock()
        .unwrap()
        .insert(database.to_owned(), (now, context));
    context
}

/// From the notes agy keeps about its last answer.
fn context(notes: &[u8]) -> Option<Context> {
    let notes = part(part(part(notes, 1)?, 9)?, 10)?;
    let (used, limit) = (number(notes, 1)?, number(notes, 4)?);
    // Anything else means that agy now keeps something different there.
    (limit >= 1000 && used <= limit * 2).then_some(Context { used, limit })
}

fn last_notes(db: &Connection) -> Option<Vec<u8>> {
    notes(db).ok().flatten()
}

/// Nothing before the first answer.
fn notes(db: &Connection) -> rusqlite::Result<Option<Vec<u8>>> {
    db.query_row(
        "select data from gen_metadata order by idx desc limit 1",
        [],
        |row| row.get(0),
    )
    .optional()
}

/// What the context is made of, the largest part first. Empty when agy keeps something
/// different there.
fn parts(db: &Connection) -> Vec<Part> {
    const LARGEST: usize = 8;
    let read = || -> Option<Vec<Part>> {
        let data = last_notes(db)?;
        let notes = part(part(part(&data, 1)?, 9)?, 10)?;
        let used = number(notes, 1)?;
        let mut found = Vec::new();
        for kind in all(part(notes, 3)?, 1)? {
            let name = label(part(kind, 1)?)?;
            // What was said has parts of the text as names.
            let messages = number(kind, 2) == Some(MESSAGES);
            let mut largest = Vec::new();
            for one in if messages { Vec::new() } else { all(kind, 5)? } {
                if let (Some(name), Some(tokens)) = (part(one, 1).and_then(label), number(one, 3)) {
                    largest.push((name, tokens));
                }
            }
            largest.sort_by_key(|(_, tokens)| std::cmp::Reverse(*tokens));
            largest.truncate(LARGEST);
            found.push(Part {
                name,
                tokens: number(kind, 4).unwrap_or(0),
                largest,
            });
        }
        // They have to add up, or these numbers mean something else by now.
        let sum: u64 = found.iter().map(|part| part.tokens).sum();
        if sum.abs_diff(used) * 20 > used {
            return None;
        }
        found.retain(|part| part.tokens > 0);
        found.sort_by_key(|part| std::cmp::Reverse(part.tokens));
        Some(found)
    };
    read().unwrap_or_default()
}

/// The files with rules that agy left out of the last request, because all together were too
/// long. It only tells the model where they are, at the end of the rules.
fn left_out(db: &Connection) -> Vec<String> {
    const SENTENCE: &str = "exceeded the rules token budget and were excluded";
    let read = || -> Option<Vec<String>> {
        let data = last_notes(db)?;
        let rules = instructions(&data)?
            .into_iter()
            .find(|one| part(one, 1) == Some(b"user_rules"))?;
        let text = std::str::from_utf8(part(rules, 2)?).ok()?;
        let (_, list) = text.rsplit_once(SENTENCE)?.1.split_once('\n')?;
        // Anything else after it means that one of the rules has this sentence itself.
        let list = list.trim_end().strip_suffix("</user_rules>")?;
        let files = list.lines().filter_map(|line| {
            // The description of a rule can follow, which can have several lines.
            let file = line.strip_prefix("- ")?;
            let end = file.find(".md: ").map_or(file.len(), |at| at + 3);
            Path::new(&file[..end])
                .is_absolute()
                .then(|| file[..end].to_owned())
        });
        Some(files.collect())
    };
    read().unwrap_or_default()
}

/// The parts of what agy tells the model at the beginning, each with a name and a text.
fn instructions(notes: &[u8]) -> Option<Vec<&[u8]>> {
    all(part(notes, 1)?, 16)
}

/// agy's number for the part with the messages.
const MESSAGES: u64 = 7;

/// A short name, not a text.
fn label(bytes: &[u8]) -> Option<String> {
    let text = std::str::from_utf8(bytes).ok()?.trim();
    let short = !text.is_empty() && text.chars().count() <= 100;
    (short && !text.contains(char::is_control)).then(|| text.to_owned())
}

/// All fields with this number. Nothing when the message can't be read.
fn all(mut data: &[u8], wanted: u64) -> Option<Vec<&[u8]>> {
    let mut found = Vec::new();
    while !data.is_empty() {
        let (key, value, rest) = field(data)?;
        if let (true, Some(Value::Bytes(bytes))) = (key == wanted, value) {
            found.push(bytes);
        }
        data = rest;
    }
    Some(found)
}

enum Value<'a> {
    Number(u64),
    Bytes(&'a [u8]),
}

/// Reads one field of a protobuf message, and gives back what comes after it.
fn field(data: &[u8]) -> Option<(u64, Option<Value<'_>>, &[u8])> {
    let (key, rest) = varint(data)?;
    let (value, rest) = match key & 7 {
        0 => {
            let (value, rest) = varint(rest)?;
            (Some(Value::Number(value)), rest)
        }
        1 => (None, rest.get(8..)?),
        2 => {
            let (length, rest) = varint(rest)?;
            let (bytes, rest) = rest.split_at_checked(usize::try_from(length).ok()?)?;
            (Some(Value::Bytes(bytes)), rest)
        }
        5 => (None, rest.get(4..)?),
        _ => return None,
    };
    Some((key >> 3, value, rest))
}

fn varint(data: &[u8]) -> Option<(u64, &[u8])> {
    let mut value = 0;
    for (i, byte) in data.iter().take(10).enumerate() {
        value |= u64::from(byte & 127) << (7 * i);
        if byte & 128 == 0 {
            return Some((value, &data[i + 1..]));
        }
    }
    None
}

pub(crate) fn part(mut data: &[u8], wanted: u64) -> Option<&[u8]> {
    while !data.is_empty() {
        let (key, value, rest) = field(data)?;
        if let (true, Some(Value::Bytes(bytes))) = (key == wanted, value) {
            return Some(bytes);
        }
        data = rest;
    }
    None
}

pub(crate) fn number(mut data: &[u8], wanted: u64) -> Option<u64> {
    while !data.is_empty() {
        let (key, value, rest) = field(data)?;
        if let (true, Some(Value::Number(number))) = (key == wanted, value) {
            return Some(number);
        }
        data = rest;
    }
    None
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase", tag = "kind")]
pub enum Block {
    User {
        at: String,
        text: String,
        /// What agy used until the next message of the user, by model.
        used: Vec<Tokens>,
    },
    Agent {
        at: String,
        text: String,
    },
    /// Tools agy used one after the other.
    Tools {
        at: String,
        tools: Vec<Tool>,
    },
    Error {
        at: String,
        text: String,
    },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Tool {
    pub name: String,
    /// The file, the command or the search it was used with.
    pub about: String,
    /// Why it didn't do what it should. Empty when agy doesn't say why.
    pub failed: Option<String>,
    /// The user stopped it or didn't allow it.
    pub stopped: bool,
    /// The file it wrote, unless that is one of agy's own.
    pub file: Option<String>,
    /// The parts of the file it replaced.
    pub changes: Vec<Change>,
}

/// Text that was replaced. Nothing before means that it was only written.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Change {
    pub before: String,
    pub after: String,
}

/// What a conversation or a part of it used of one model.
#[derive(Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Tokens {
    pub model: String,
    pub input: u64,
    pub cached: u64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cache_write: Option<u64>,
    pub output: u64,
    pub quote: Quote,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Content {
    pub blocks: Vec<Block>,
    /// The files agy wrote, and how often.
    pub files: Vec<(String, u32)>,
    pub tokens: Vec<Tokens>,
    /// What the context is made of.
    pub parts: Vec<Part>,
    /// Files with rules that didn't reach the model.
    pub left_out: Vec<String>,
    /// It started subagents. Their tokens are in conversations of their own.
    pub helpers: bool,
    /// It is a fork and has answers of the original, whose tokens count there.
    pub forked: bool,
}

#[derive(Deserialize)]
struct Step {
    #[serde(rename = "type")]
    kind: String,
    #[serde(default)]
    created_at: String,
    content: Option<String>,
    error: Option<String>,
    #[serde(default)]
    status: String,
    exit_code: Option<i64>,
    #[serde(default)]
    model: String,
    input_tokens: Option<u64>,
    #[serde(default)]
    cache_read_tokens: u64,
    #[serde(default, alias = "cache_creation_input_tokens")]
    cache_write_tokens: Option<u64>,
    #[serde(default)]
    output_tokens: u64,
    #[serde(default)]
    tool_calls: Vec<Call>,
}

#[derive(Deserialize)]
struct Call {
    #[serde(default)]
    name: String,
    #[serde(default)]
    args: serde_json::Map<String, serde_json::Value>,
}

impl Call {
    fn text(&self, keys: &[&str]) -> Option<&str> {
        keys.iter()
            .find_map(|key| self.args.get(*key)?.as_str())
            // Some versions of agy put quotes around the text.
            .map(|text| text.trim().trim_matches('"'))
            .filter(|text| !text.is_empty())
    }

    /// The file it wrote, unless that is one of agy's own.
    fn wrote(&self) -> Option<&str> {
        let writes = [
            "write_to_file",
            "write_file",
            "edit_file",
            "replace_file_content",
            "multi_replace_file_content",
        ];
        writes
            .contains(&self.name.as_str())
            .then(|| self.text(&["TargetFile", "Path"]))?
            .filter(|path| !path.replace('\\', "/").contains(OWN))
    }

    /// What it wrote, as far as agy's own tools say it.
    fn changes(&self) -> Vec<Change> {
        if self.wrote().is_none() {
            return Vec::new();
        }
        let part = |args: &serde_json::Map<String, serde_json::Value>| {
            let text = |keys: &[&str]| keys.iter().find_map(|key| args.get(*key)?.as_str());
            let before = text(&["Target", "TargetContent"]);
            let after = text(&[
                "Replacement",
                "ReplacementContent",
                "Content",
                "CodeContent",
            ]);
            (before.is_some() || after.is_some()).then(|| Change {
                before: cut(before.unwrap_or_default(), LONGEST),
                after: cut(after.unwrap_or_default(), LONGEST),
            })
        };
        // Several at once come as a list, in some versions of agy as its text.
        let chunks = self
            .args
            .get("ReplacementChunks")
            .and_then(|chunks| match chunks {
                serde_json::Value::String(text) => serde_json::from_str(text).ok(),
                other => other.as_array().cloned(),
            });
        match chunks {
            Some(chunks) => chunks.iter().filter_map(|c| part(c.as_object()?)).collect(),
            None => part(&self.args).into_iter().collect(),
        }
    }

    fn about(&self) -> String {
        let text = self.text(&[
            "CommandLine",
            "TargetFile",
            "AbsolutePath",
            "Path",
            "DirectoryPath",
            "Query",
            "query",
            "Url",
            "ToolName",
            "Role",
            "Prompt",
            "toolSummary",
        ]);
        cut(text.unwrap_or_default().lines().next().unwrap_or(""), 300)
    }
}

fn cut(text: &str, most: usize) -> String {
    match text.char_indices().nth(most) {
        Some((end, _)) => format!("{}…", &text[..end]),
        None => text.to_owned(),
    }
}

impl From<&Call> for Tool {
    fn from(call: &Call) -> Self {
        Self {
            name: call.name.clone(),
            about: call.about(),
            failed: None,
            stopped: false,
            file: None,
            changes: Vec::new(),
        }
    }
}

/// The last steps of a conversation, the newest first. Only looks at the end of the
/// transcript, which can be long.
fn last_steps(data: &Path, id: &str) -> Vec<Step> {
    const END: u64 = 256 * 1024;
    let logs = data.join(format!("brain/{id}/.system_generated/logs"));
    let read = || -> std::io::Result<Vec<u8>> {
        let mut file = File::open(logs.join("transcript_full.jsonl"))
            .or_else(|_| File::open(logs.join("transcript.jsonl")))?;
        let length = file.metadata()?.len();
        file.seek(SeekFrom::Start(length.saturating_sub(END)))?;
        let mut end = Vec::new();
        file.read_to_end(&mut end)?;
        Ok(end)
    };
    read()
        .unwrap_or_default()
        .rsplit(|b| *b == b'\n')
        .filter_map(|line| serde_json::from_slice(line).ok())
        .collect()
}

/// What agy does in a conversation right now, or asks about. After its answer that is what
/// goes on in the background: a command, a timer or a subagent.
pub fn doing(data: &Path, id: &str) -> Option<Tool> {
    last_tool(data, id)
        .or_else(|| behind(data, id).ok()?)
        .or_else(|| {
            let helpers = at_work(data, id).ok()?;
            helpers.iter().find_map(|helper| subagent(data, helper))
        })
}

/// The start of a subagent as its starter asked for it, from what agy saves with it.
fn subagent(data: &Path, id: &str) -> Option<Tool> {
    let about = about(data, id)?;
    let wanted = part(&about, 8)?;
    let text = |field| {
        let text = std::str::from_utf8(part(wanted, field)?).ok()?;
        Some(serde_json::Value::from(text)).filter(|text| text != "")
    };
    let args = [("Role", 2), ("Prompt", 3)].map(|(name, field)| (name.to_owned(), text(field)));
    Some(Tool::from(&Call {
        name: "invoke_subagent".to_owned(),
        args: args
            .into_iter()
            .filter_map(|(name, text)| Some((name, text?)))
            .collect(),
    }))
}

/// The command or the timer that was started last and still goes on in the background.
fn behind(data: &Path, id: &str) -> rusqlite::Result<Option<Tool>> {
    /// Set for what is meant to stay, such as a dev server.
    const STAYS: u64 = 6;
    let db = open(&data.join(format!("conversations/{id}.db")))?;
    let mut query = db.prepare(
        "select metadata, task_details from steps
         where status = ?1 and length(task_details) > 0 order by idx desc",
    )?;
    let mut rows = query.query([GOES_ON])?;
    while let Some(row) = rows.next()? {
        let (step, details): (Vec<u8>, Vec<u8>) = (row.get(0)?, row.get(1)?);
        if number(&details, STAYS).unwrap_or(0) == 0 {
            return Ok(called(&step));
        }
    }
    Ok(None)
}

/// The tool that a step was made for, from what agy saves about the step.
fn called(step: &[u8]) -> Option<Tool> {
    let call = part(step, 4)?;
    Some(Tool::from(&Call {
        name: std::str::from_utf8(part(call, 2)?).ok()?.to_owned(),
        args: serde_json::from_slice(part(call, 3)?).ok()?,
    }))
}

/// The last tool of agy's last answer.
fn last_tool(data: &Path, id: &str) -> Option<Tool> {
    last_steps(data, id)
        .iter()
        // What came before the user's last message is over.
        .take_while(|step| step.kind != "USER_INPUT")
        .find(|step| step.kind == "PLANNER_RESPONSE")?
        .tool_calls
        .last()
        .map(Tool::from)
}

/// The id of the model that gave the last answer in a conversation. Nothing for one that
/// works with two models, because the answers don't say which pair it is.
pub fn last_model(data: &Path, id: &str) -> Option<String> {
    let db = open(&data.join(format!("conversations/{id}.db"))).ok()?;
    if works_with_two(&last_notes(&db)?)? {
        return None;
    }
    last_steps(data, id)
        .into_iter()
        .find(|step| step.kind == "PLANNER_RESPONSE" && !step.model.is_empty())
        .map(|step| step.model)
}

/// The branch that was checked out when a conversation began. agy saves it next to the folder.
pub fn began_on(data: &Path, id: &str) -> Option<String> {
    let db = open(&data.join(format!("conversations/{id}.db"))).ok()?;
    let notes: Vec<u8> = db
        .query_row("select data from trajectory_metadata_blob", [], |row| {
            row.get(0)
        })
        .ok()?;
    let branch = std::str::from_utf8(part(part(&notes, 1)?, 4)?).ok()?;
    // Without a branch, some versions could give the name Git has for that.
    (!branch.is_empty() && branch != "HEAD").then(|| branch.to_owned())
}

/// Whether one model planned and another one did the work, which agy calls Orchestrator.
/// Its instructions to the model have a part about it then. Nothing when they can't be read.
fn works_with_two(notes: &[u8]) -> Option<bool> {
    let parts = instructions(notes)?;
    let names: Vec<&[u8]> = parts.iter().filter_map(|one| part(one, 1)).collect();
    // One that every conversation has. Without it something else is there by now.
    names
        .contains(&b"identity".as_slice())
        .then(|| names.contains(&b"plan_execute_protocol".as_slice()))
}

/// Reads a conversation from its transcript. None when there is no such conversation.
pub fn content(home: &Path, place: Place, id: &str, prices: &prices::Table) -> Option<Content> {
    uuid::Uuid::parse_str(id).ok()?;
    let logs = home
        .join(place.data())
        .join(format!("brain/{id}/.system_generated/logs"));
    let Ok(file) = File::open(logs.join("transcript_full.jsonl"))
        .or_else(|_| File::open(logs.join("transcript.jsonl")))
    else {
        return without_transcript(&home.join(place.data()), id);
    };
    let data = home.join(place.data());
    let db = open(&data.join(format!("conversations/{id}.db"))).ok();
    let began = db.as_ref().and_then(began);
    let mut forked = false;
    let mut blocks: Vec<Block> = Vec::new();
    let mut files: Vec<(String, u32)> = Vec::new();
    let mut tokens: Vec<Tokens> = Vec::new();
    // Where the last message of the user is.
    let mut asked: Option<usize> = None;
    // Tools whose answer is still to come. The answers have the order of the calls.
    let mut waiting: VecDeque<usize> = VecDeque::new();
    for line in BufReader::new(file).split(b'\n').map_while(Result::ok) {
        let Ok(step) = serde_json::from_slice::<Step>(&line) else {
            continue;
        };
        let at = step.created_at;
        let text = |text: Option<String>| {
            text.map(|text| cut(text.trim(), LONGEST))
                .filter(|text| !text.is_empty())
        };
        if step.kind != "GENERIC" {
            waiting.clear();
        }
        match step.kind.as_str() {
            "GENERIC" => {
                let (Some(i), Some(Block::Tools { tools, .. })) =
                    (waiting.pop_front(), blocks.last_mut())
                else {
                    continue;
                };
                let Some(tool) = tools.get_mut(i) else {
                    continue;
                };
                tool.stopped = step.status == "CANCELED";
                if step.status == "ERROR" || step.exit_code.is_some_and(|code| code != 0) {
                    tool.failed = Some(
                        text(step.error)
                            .or_else(|| text(step.content))
                            .unwrap_or_default(),
                    );
                }
            }
            "USER_INPUT" => {
                let text = step.content.as_deref().map(|text| written(text).to_owned());
                if let Some(text) = text.map(|t| cut(&t, LONGEST)).filter(|t| !t.is_empty()) {
                    asked = Some(blocks.len());
                    let used = Vec::new();
                    blocks.push(Block::User { at, text, used });
                }
            }
            "PLANNER_RESPONSE" => {
                if let Some(input) = step.input_tokens {
                    let asked_at = OffsetDateTime::parse(&at, &Rfc3339)
                        .ok()
                        .map(OffsetDateTime::unix_timestamp);
                    let quote = prices.quote(&TokensInput {
                        model: &step.model,
                        tier: STANDARD_TIER,
                        at: asked_at,
                        input,
                        cached: step.cache_read_tokens,
                        cache_write: step.cache_write_tokens,
                        output: step.output_tokens,
                    });
                    let answer = Tokens {
                        model: step.model,
                        input,
                        cached: step.cache_read_tokens,
                        cache_write: step.cache_write_tokens,
                        output: step.output_tokens,
                        quote,
                    };
                    let last = asked.and_then(|i| blocks.get_mut(i));
                    if let Some(Block::User { used, .. }) = last {
                        count(used, &answer);
                    }
                    let older = |began: u64| asked_at.is_some_and(|ts| ts < began.cast_signed());
                    if began.is_some_and(older) {
                        forked = true;
                    } else {
                        count(&mut tokens, &answer);
                    }
                }
                if let Some(text) = text(step.content) {
                    let at = at.clone();
                    blocks.push(Block::Agent { at, text });
                }
                for call in &step.tool_calls {
                    if let Some(path) = call.wrote() {
                        match files.iter_mut().find(|(known, _)| known == path) {
                            Some((_, times)) => *times += 1,
                            None => files.push((path.to_owned(), 1)),
                        }
                    }
                    let tool = Tool {
                        file: call.wrote().map(str::to_owned),
                        changes: call.changes(),
                        ..Tool::from(call)
                    };
                    match blocks.last_mut() {
                        Some(Block::Tools { tools, .. }) => {
                            waiting.push_back(tools.len());
                            tools.push(tool);
                        }
                        _ => {
                            waiting.push_back(0);
                            blocks.push(Block::Tools {
                                at: at.clone(),
                                tools: vec![tool],
                            });
                        }
                    }
                }
            }
            "ERROR_MESSAGE" => {
                if let Some(text) = text(step.error).or_else(|| text(step.content)) {
                    // agy tries again by itself, and says the same each time.
                    if !matches!(blocks.last(), Some(Block::Error { text: old, .. }) if *old == text)
                    {
                        blocks.push(Block::Error { at, text });
                    }
                }
            }
            _ => {}
        }
    }
    Some(Content {
        blocks,
        files,
        tokens,
        forked,
        helpers: starters(&data).is_ok_and(|all| all.iter().any(|(_, starter)| starter == id)),
        parts: db.as_ref().map(parts).unwrap_or_default(),
        left_out: db.as_ref().map(left_out).unwrap_or_default(),
    })
}

/// agy writes no transcript when it fails right at the start, but it saves why.
fn without_transcript(data: &Path, id: &str) -> Option<Content> {
    if !data.join(format!("conversations/{id}.db")).is_file() {
        return None;
    }
    let reason = failure(data, id).filter(|reason| !reason.is_empty());
    let error = reason.map(|text| Block::Error {
        at: String::new(),
        text,
    });
    Some(Content {
        blocks: error.into_iter().collect(),
        files: Vec::new(),
        tokens: Vec::new(),
        parts: Vec::new(),
        left_out: Vec::new(),
        helpers: false,
        forked: false,
    })
}

/// Adds an answer to the others of the same model.
fn count(all: &mut Vec<Tokens>, answer: &Tokens) {
    let i = match all.iter().position(|sum| sum.model == answer.model) {
        Some(i) => i,
        None => {
            all.push(Tokens {
                model: answer.model.clone(),
                cache_write: answer.cache_write.map(|_| 0),
                ..Tokens::default()
            });
            all.len() - 1
        }
    };
    all[i].input += answer.input;
    all[i].cached += answer.cached;
    all[i].cache_write = match (all[i].cache_write, answer.cache_write) {
        (Some(a), Some(b)) => Some(a + b),
        _ => None,
    };
    all[i].output += answer.output;
    all[i].quote.add(&answer.quote);
}

/// The conversation as Markdown, for other programs. The names are for the headings.
pub fn markdown(title: &str, content: &Content, user: &str, agent: &str) -> String {
    let mut text = format!("# {}\n", title.lines().next().unwrap_or_default());
    for block in &content.blocks {
        // Writing to a string can't fail.
        let _ = match block {
            Block::User { at, text: said, .. } => write!(text, "\n## {user} · {at}\n\n{said}\n"),
            Block::Agent { at, text: said } => write!(text, "\n## {agent} · {at}\n\n{said}\n"),
            Block::Tools { tools, .. } => {
                text.push('\n');
                tools.iter().try_for_each(|tool| {
                    writeln!(text, "- `{}` {}", tool.name, tool.about.replace('`', "'"))
                })
            }
            Block::Error { text: said, .. } => {
                write!(text, "\n> {}\n", said.replace('\n', "\n> "))
            }
        };
    }
    text
}
