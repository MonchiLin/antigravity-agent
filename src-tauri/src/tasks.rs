//! Tells the user when agy has finished a task in a terminal, or waits for an answer.
//! Reads the states agy saves about its conversations, and changes nothing.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use rusqlite::{Connection, OpenFlags};
use tauri::AppHandle;

use crate::alerts;
use crate::lang::pick;
use crate::model::Account;
use crate::search::folder;
use crate::store::store;

const DATA: &str = ".gemini/antigravity-cli";
const PAUSE: Duration = Duration::from_secs(3);
/// The user is most likely still looking at shorter tasks.
const SHORT: Duration = Duration::from_secs(15);
/// Time to answer before a notification about it.
const ANSWER: Duration = Duration::from_secs(6);
/// How agy saves the state of a step.
const CANCELED: i64 = 6;
pub const WAITING: i64 = 9;

/// A conversation in which agy is at work.
struct Task {
    since: Instant,
    /// Since when it waits for the user.
    waits: Option<Instant>,
    told: bool,
    canceled: bool,
    /// It was at work before this app looked, so how long is unknown.
    old: bool,
}

struct Seen {
    id: String,
    title: String,
    folder: Option<String>,
    working: bool,
}

pub fn watch(app: &AppHandle) {
    let mut tasks: HashMap<(String, String), Task> = HashMap::new();
    let mut first = true;
    loop {
        std::thread::sleep(PAUSE);
        let accounts: Vec<(Account, PathBuf)> = {
            let store = store(app);
            let data = store.data();
            if !data.settings.task_alerts {
                tasks.clear();
                first = true;
                continue;
            }
            data.accounts
                .iter()
                .filter(|a| !a.paused)
                .map(|a| (a.clone(), store.account_home(&a.id)))
                .collect()
        };
        for (account, home) in accounts {
            // Without a list there are no conversations yet.
            for seen in list(&home).unwrap_or_default() {
                look(app, &account, &home, seen, &mut tasks, first);
            }
        }
        first = false;
    }
}

fn look(
    app: &AppHandle,
    account: &Account,
    home: &Path,
    seen: Seen,
    tasks: &mut HashMap<(String, String), Task>,
    first: bool,
) {
    let key = (account.id.clone(), seen.id.clone());
    if !seen.working {
        if let Some(task) = tasks.remove(&key) {
            // The cancellation can come right before the end.
            let canceled = task.canceled || last_step(&home.join(DATA), &seen.id) == Some(CANCELED);
            if !canceled && !task.old && task.since.elapsed() >= SHORT {
                tell(app, account, &seen, false);
            }
        }
        return;
    }
    let task = tasks.entry(key).or_insert_with(|| Task {
        since: Instant::now(),
        waits: None,
        told: false,
        canceled: false,
        old: first,
    });
    match last_step(&home.join(DATA), &seen.id) {
        Some(WAITING) => {
            let waits = *task.waits.get_or_insert_with(Instant::now);
            if !task.told && !task.old && waits.elapsed() >= ANSWER {
                task.told = true;
                tell(app, account, &seen, true);
            }
        }
        step => {
            // It goes on, so the next question is a new one.
            if step.is_some() {
                task.waits = None;
                task.told = false;
                task.old = false;
            }
            task.canceled = step == Some(CANCELED);
        }
    }
}

/// The conversations agy used last. Those of its helpers aren't the user's concern.
fn list(home: &Path) -> rusqlite::Result<Vec<Seen>> {
    let db = open(&home.join(DATA).join("conversation_summaries.db"))?;
    let mut query = db.prepare(
        "select conversation_id, coalesce(nullif(title, ''), preview), workspace_uris, status
         from conversation_summaries where nesting_depth = 0
         order by last_modified_time desc limit 20",
    )?;
    let rows = query.query_map([], |row| {
        let folders: String = row.get(2)?;
        let status: String = row.get(3)?;
        Ok(Seen {
            id: row.get(0)?,
            title: row.get(1)?,
            folder: folder(&folders),
            working: status == "CASCADE_RUN_STATUS_RUNNING",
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

fn tell(app: &AppHandle, account: &Account, seen: &Seen, waits: bool) {
    let (project, private) = {
        let store = store(app);
        let data = store.data();
        let folder = seen.folder.as_deref().map(Path::new);
        let known = folder.and_then(|folder| {
            let wanted = crate::switch::plain(folder);
            data.projects
                .iter()
                .find(|p| crate::switch::plain(Path::new(&p.path)) == wanted)
                .map(|p| p.name.clone())
        });
        let name = known.or_else(|| {
            folder
                .and_then(Path::file_name)
                .map(|name| name.to_string_lossy().into_owned())
        });
        (name.unwrap_or_default(), data.settings.hide_private)
    };
    let what = if waits {
        pick(
            app,
            ["Waiting for your answer", "正在等你确认", "正在等你確認"],
        )
    } else {
        pick(app, ["The task has ended", "任务已结束", "任務已結束"])
    };
    let title = if project.is_empty() {
        what.to_owned()
    } else {
        format!("{project} · {what}")
    };
    let mut body = account.name.clone();
    let about = seen.title.lines().next().unwrap_or_default().trim();
    if !private && !about.is_empty() {
        let short: String = about.chars().take(80).collect();
        body = format!("{body} · {short}");
    }
    alerts::notify(app, title, body);
}
