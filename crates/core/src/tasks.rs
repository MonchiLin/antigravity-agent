//! What agy is at work on, from the states it saves about its conversations. Only reads.

use std::path::Path;
use std::time::{Duration, Instant};

use rusqlite::{Connection, OpenFlags};
use serde::Serialize;
use time::format_description::well_known::Rfc3339;
use time::OffsetDateTime;

use crate::model::now;
use crate::search::folder;
use crate::talks::{self, Place, State, Tool};

/// The user is most likely still looking at shorter tasks.
pub const SHORT: Duration = Duration::from_secs(15);
/// Time to answer before a notification about it.
pub const ANSWER: Duration = Duration::from_secs(6);
/// How agy saves the state of a step.
pub const CANCELED: i64 = 6;
pub const WAITING: i64 = 9;
/// Ended tasks that are still listed.
pub const KEPT: usize = 20;

/// Something agy works on or has worked on since this app was started.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Task {
    pub account_id: String,
    /// Of the conversation.
    pub id: String,
    pub place: Place,
    pub title: String,
    pub folder: Option<String>,
    /// Idle once it has ended.
    pub state: State,
    /// When the user asked for it, in seconds since 1970.
    pub since: u64,
    /// When it ended or began to wait.
    pub changed: Option<u64>,
    /// What agy does right now, or wants to do and asks about.
    pub doing: Option<Tool>,
    pub canceled: bool,
}

pub type Key = (String, Place, String);

/// A conversation in which agy is at work.
pub struct Active {
    pub task: Task,
    pub seen: Instant,
    /// Since when it waits for the user.
    pub waits: Option<Instant>,
    pub told: bool,
    /// It was at work before this app looked, so the user may know already.
    pub old: bool,
}

pub struct Seen {
    pub id: String,
    pub title: String,
    pub folder: Option<String>,
    pub asked: u64,
    pub working: bool,
}

pub fn begin(account: &str, place: Place, seen: &Seen, old: bool) -> Active {
    Active {
        task: Task {
            account_id: account.to_owned(),
            id: seen.id.clone(),
            place,
            title: String::new(),
            folder: None,
            state: State::Working,
            since: seen.asked,
            changed: None,
            doing: None,
            canceled: false,
        },
        seen: Instant::now(),
        waits: None,
        told: false,
        old,
    }
}

pub fn follow(active: &mut Active, data: &Path, seen: Seen) {
    let step = last_step(data, &seen.id);
    let task = &mut active.task;
    task.doing = talks::doing(data, &seen.id);
    task.title = seen.title;
    task.folder = seen.folder;
    task.since = seen.asked;
    if step == Some(WAITING) {
        if active.waits.is_none() {
            active.waits = Some(Instant::now());
            task.changed = Some(now());
        }
        task.state = State::Waiting;
    } else {
        task.state = State::Working;
        // It goes on, so the next question is a new one.
        if step.is_some() {
            active.waits = None;
            active.told = false;
            active.old = false;
            task.changed = None;
        }
        task.canceled = step == Some(CANCELED);
    }
}

/// The conversations agy used last. Those of its helpers aren't the user's concern.
pub fn list(data: &Path) -> rusqlite::Result<Vec<Seen>> {
    let db = open(&data.join("conversation_summaries.db"))?;
    let mut query = db.prepare(
        "select conversation_id, coalesce(nullif(title, ''), preview), workspace_uris, status,
                last_user_input_time
         from conversation_summaries where nesting_depth = 0
         order by last_modified_time desc limit 20",
    )?;
    let rows = query.query_map([], |row| {
        let status: String = row.get::<_, Option<String>>(3)?.unwrap_or_default();
        let asked: String = row.get::<_, Option<String>>(4)?.unwrap_or_default();
        Ok(Seen {
            id: row.get(0)?,
            title: row.get::<_, Option<String>>(1)?.unwrap_or_default(),
            folder: folder(&row.get::<_, Option<String>>(2)?.unwrap_or_default()),
            asked: OffsetDateTime::parse(&asked.replacen(' ', "T", 1), &Rfc3339)
                .map_or_else(|_| now(), |at| at.unix_timestamp().max(0).cast_unsigned()),
            working: status == talks::RUNNING,
        })
    })?;
    Ok(rows
        .flatten()
        // It becomes part of a path.
        .filter(|seen| uuid::Uuid::parse_str(&seen.id).is_ok())
        .collect())
}

/// The state of the last step, or that it waits if any of the latest does.
pub fn last_step(data: &Path, id: &str) -> Option<i64> {
    let db = open(&data.join(format!("conversations/{id}.db"))).ok()?;
    let mut query = db
        .prepare("select status from steps order by idx desc limit 8")
        .ok()?;
    let states: Vec<i64> = query
        .query_map([], |row| row.get(0))
        .ok()?
        .flatten()
        .collect();
    if states.contains(&WAITING) {
        return Some(WAITING);
    }
    states.first().copied()
}

pub fn open(path: &Path) -> rusqlite::Result<Connection> {
    let db = Connection::open_with_flags(
        path,
        OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_NO_MUTEX,
    )?;
    db.busy_timeout(Duration::from_secs(1))?;
    Ok(db)
}
