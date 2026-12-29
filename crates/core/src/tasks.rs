//! Follows what agy is at work on, and tells the user when a task in a terminal has
//! finished or waits for an answer. Reads the states agy saves about its
//! conversations, and changes nothing.

use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant, SystemTime};

use rusqlite::{Connection, OpenFlags};
use serde::{Deserialize, Serialize};
use time::format_description::well_known::Rfc3339;
use time::OffsetDateTime;

use crate::again::{self, Which};
use crate::awake::Awake;
use crate::copies;
use crate::core::{Core, Goal};
use crate::lang;
use crate::model::{now, Account};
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
/// Unread completed or failed tasks persisted across restarts.
pub const UNREAD_KEPT: usize = 50;

/// A completed or failed task the user hasn't reviewed yet, persisted across restarts.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UnreadTask {
    pub account_id: String,
    pub id: String,
    pub place: Place,
    pub title: String,
    pub folder: Option<String>,
    /// Failure reason when stopped by an error, or None when finished normally.
    pub failed: Option<String>,
    /// When it ended, in seconds since 1970.
    pub ended_at: u64,
}

/// Inserts a finished or failed task at the front of the unread list, deduplicating by key.
pub fn record_unread(list: &mut Vec<UnreadTask>, task: &Task) {
    list.retain(|item| {
        !(item.account_id == task.account_id && item.place == task.place && item.id == task.id)
    });
    list.insert(
        0,
        UnreadTask {
            account_id: task.account_id.clone(),
            id: task.id.clone(),
            place: task.place,
            title: task.title.clone(),
            folder: task.folder.clone(),
            failed: task.failed.clone(),
            ended_at: task.changed.unwrap_or_else(now),
        },
    );
    list.truncate(UNREAD_KEPT);
}

pub fn mark_read(list: &mut Vec<UnreadTask>, account_id: &str, place: Place, id: &str) -> bool {
    let before = list.len();
    list.retain(|item| !(item.account_id == account_id && item.place == place && item.id == id));
    list.len() != before
}

pub fn mark_all_read(list: &mut Vec<UnreadTask>) -> bool {
    if list.is_empty() {
        return false;
    }
    list.clear();
    true
}

pub fn forget_account(list: &mut Vec<UnreadTask>, account_id: &str) {
    list.retain(|item| item.account_id != account_id);
}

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
    /// Why agy gave up, in its own words. Empty when it doesn't say.
    pub failed: Option<String>,
    /// It has ended, but its terminal is still open.
    pub open: bool,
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
            failed: None,
            open: false,
        },
        seen: Instant::now(),
        waits: None,
        told: false,
        old,
    }
}

pub fn follow(active: &mut Active, data: &Path, seen: Seen) {
    let step = last_step(data, &seen.id);
    let asking = talks::asking(data, &seen.id);
    let task = &mut active.task;
    task.doing = talks::doing(data, asking.as_ref().unwrap_or(&seen.id));
    task.title = seen.title;
    task.folder = seen.folder;
    task.since = seen.asked;
    if asking.is_some() {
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
    let mut query = db.prepare(&format!(
        "select conversation_id, coalesce(nullif(title, ''), preview), workspace_uris, {},
                last_user_input_time
         from conversation_summaries where nesting_depth = 0
         order by last_modified_time desc limit 20",
        talks::works(&db)
    ))?;
    let rows = query.query_map([], |row| {
        let asked: String = row.get::<_, Option<String>>(4)?.unwrap_or_default();
        Ok(Seen {
            id: row.get(0)?,
            title: row.get::<_, Option<String>>(1)?.unwrap_or_default(),
            folder: folder(&row.get::<_, Option<String>>(2)?.unwrap_or_default()),
            asked: OffsetDateTime::parse(&asked.replacen(' ', "T", 1), &Rfc3339)
                .map_or_else(|_| now(), |at| at.unix_timestamp().max(0).cast_unsigned()),
            working: row.get(3)?,
        })
    })?;
    Ok(rows
        .flatten()
        // It becomes part of a path.
        .filter(|seen| uuid::Uuid::parse_str(&seen.id).is_ok())
        .collect())
}

/// What agy does right now, read once. The desktop app only counts while it is open.
pub fn current(accounts: &[(String, PathBuf)], apps: &HashSet<String>) -> Vec<Task> {
    let mut all = Vec::new();
    for (account, home) in accounts {
        for place in Place::ALL {
            let data = home.join(place.data());
            for seen in list(&data).unwrap_or_default() {
                let open = match place {
                    Place::Terminal => talks::is_open(&data, &seen.id),
                    Place::App => apps.contains(account),
                };
                if seen.working && open {
                    let mut active = begin(account, place, &seen, true);
                    follow(&mut active, &data, seen);
                    // Nobody has watched it, so it isn't known since when it waits.
                    active.task.changed = None;
                    all.push(active.task);
                }
            }
        }
    }
    all.sort_by_key(|task| (task.state != State::Waiting, task.since));
    all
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

/// Why the conversation ended, if its last step is an error. After one that agy got over by
/// itself there are more steps.
pub fn failure(data: &Path, id: &str) -> Option<String> {
    /// agy's number for a step with an error.
    const ERROR: i64 = 17;
    const LONGEST: usize = 300;
    let db = open(&data.join(format!("conversations/{id}.db"))).ok()?;
    let (kind, content): (i64, Option<Vec<u8>>) = db
        .query_row(
            "select step_type, step_payload from steps order by idx desc limit 1",
            [],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .ok()?;
    if kind != ERROR {
        return None;
    }
    // The second text is the reason, the first one says only that there was an error.
    let reason = content.as_deref().and_then(|content| {
        let error = talks::part(talks::part(content, 24)?, 3)?;
        let text = |field| {
            let text = std::str::from_utf8(talks::part(error, field)?).ok()?;
            text.lines().map(str::trim).find(|line| !line.is_empty())
        };
        text(2).or_else(|| text(1))
    });
    Some(reason.unwrap_or_default().chars().take(LONGEST).collect())
}

pub fn open(path: &Path) -> rusqlite::Result<Connection> {
    let db = Connection::open_with_flags(
        path,
        OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_NO_MUTEX,
    )?;
    db.busy_timeout(Duration::from_secs(1))?;
    Ok(db)
}

/// The size of a file and when it was changed.
pub type Stamp = Option<(u64, Option<SystemTime>)>;

pub fn stamp(file: &Path) -> Stamp {
    let meta = fs::metadata(file).ok()?;
    // Reading a database leaves an empty file behind.
    (meta.len() > 0).then(|| (meta.len(), meta.modified().ok()))
}

/// Both files of a database. What is new is only in the second one at first. As long as
/// they stay the same, so does what is in them.
pub fn stamps(database: &Path) -> [Stamp; 2] {
    [stamp(database), stamp(&database.with_extension("db-wal"))]
}

const PAUSE: Duration = Duration::from_secs(3);

pub fn watch(app: &Core) {
    let mut active: HashMap<Key, Active> = HashMap::new();
    let mut ended: Vec<Task> = Vec::new();
    let mut awake = Awake::default();
    let mut first = true;
    loop {
        let (accounts, apps, alerts) = {
            let store = app.store();
            let data = store.data();
            let accounts: Vec<(Account, PathBuf)> = data
                .accounts
                .iter()
                .filter(|a| !a.paused)
                .map(|a| (a.clone(), store.account_home(&a.id)))
                .collect();
            let apps = store.running.lock().unwrap().clone();
            (accounts, apps, data.settings.task_alerts)
        };
        let mut present: HashSet<Key> = HashSet::new();
        let mut newly_unread: Vec<Task> = Vec::new();
        let mut restarted: Vec<Key> = Vec::new();
        for (account, home) in &accounts {
            for place in Place::ALL {
                let data = home.join(place.data());
                let Ok(list) = list(&data) else {
                    // There is none yet, or agy is writing it.
                    present.extend(
                        active
                            .keys()
                            .filter(|(id, p, _)| *id == account.id && *p == place)
                            .cloned(),
                    );
                    continue;
                };
                for seen in list {
                    let key = (account.id.clone(), place, seen.id.clone());
                    // Only looked at while it should be at work, as `is_open` asks for.
                    let open = || match place {
                        Place::Terminal => talks::is_open(&data, &seen.id),
                        Place::App => apps.contains(&account.id),
                    };
                    if seen.working && open() {
                        let fresh = !active.contains_key(&key);
                        let task = active
                            .entry(key.clone())
                            .or_insert_with(|| begin(&account.id, place, &seen, first));
                        follow(task, &data, seen);
                        if fresh {
                            restarted.push(key.clone());
                        }
                        if alerts && place == Place::Terminal {
                            remind(app, account, task);
                        }
                        present.insert(key);
                    } else if let Some(mut done) = active.remove(&key) {
                        // The cancellation can come right before the end.
                        done.task.canceled |= last_step(&data, &seen.id) == Some(CANCELED);
                        // Closing the terminal ends it too, and the user did that.
                        let closed = seen.working;
                        done.task.failed =
                            failure(&data, &seen.id).filter(|_| !done.task.canceled && !closed);
                        // It can have waited until the last look.
                        done.task.state = State::Idle;
                        let completed_or_failed = !done.task.canceled && !closed;
                        if alerts
                            && place == Place::Terminal
                            && completed_or_failed
                            && !done.old
                            && done.seen.elapsed() >= SHORT
                        {
                            tell(app, account, &done.task);
                        }
                        done.task.canceled |= closed;
                        done.task.open = place == Place::Terminal && !closed;
                        done.task.changed = Some(now());
                        done.task.doing = None;
                        if completed_or_failed {
                            newly_unread.push(done.task.clone());
                        }
                        ended.insert(0, done.task);
                    }
                }
            }
        }
        if !newly_unread.is_empty() || !restarted.is_empty() {
            let need_clear = !restarted.is_empty() && {
                let unread = &app.store().data().unread_tasks;
                restarted.iter().any(|(a, p, id)| {
                    unread
                        .iter()
                        .any(|u| u.account_id == *a && u.place == *p && u.id == *id)
                })
            };
            if !newly_unread.is_empty() || need_clear {
                let _ = app.update(|data| {
                    for (a, p, id) in &restarted {
                        mark_read(&mut data.unread_tasks, a, *p, id);
                    }
                    for task in &newly_unread {
                        record_unread(&mut data.unread_tasks, task);
                    }
                    Ok(())
                });
            }
        }
        active.retain(|key, _| present.contains(key));
        // One that goes on isn't over.
        ended.retain(|task| {
            accounts.iter().any(|(a, _)| a.id == task.account_id)
                && !active.contains_key(&(task.account_id.clone(), task.place, task.id.clone()))
        });
        let mut once = HashSet::new();
        ended.retain(|task| once.insert(task.id.clone()));
        ended.truncate(KEPT);
        // Not again once it was closed, so agy hardly ever finds its lock taken.
        for task in ended.iter_mut().filter(|task| task.open) {
            let home = accounts.iter().find(|(a, _)| a.id == task.account_id);
            task.open = home
                .is_some_and(|(_, home)| talks::is_open(&home.join(task.place.data()), &task.id));
        }
        first = false;
        let working = active
            .keys()
            .filter(|(_, place, _)| *place == Place::Terminal)
            .map(|(account_id, _, id)| Which {
                account_id: account_id.clone(),
                id: id.clone(),
            })
            .collect();
        let again = again::follow(app.store(), working);

        let mut all: Vec<Task> = active.values().map(|a| a.task.clone()).collect();
        // Those that wait first, and of them the one that has waited longest.
        all.sort_by_key(|t| (t.state != State::Waiting, t.changed, t.since));
        all.extend(ended.iter().cloned());
        let told = awake.follow(app, &all);
        let changed = {
            let store = app.store();
            let mut shown = store.tasks.lock().unwrap();
            let changed = *shown != all;
            *shown = all;
            changed || again || told
        };
        if changed {
            app.publish();
        }
        std::thread::sleep(PAUSE);
    }
}

fn remind(app: &Core, account: &Account, active: &mut Active) {
    let waited = active.waits.is_some_and(|since| since.elapsed() >= ANSWER);
    if waited && !active.told && !active.old {
        active.told = true;
        tell(app, account, &active.task);
    }
}

/// Brings the terminal of a task to the front, if it can be found.
pub async fn show(app: &Core, account_id: &str, id: &str) -> bool {
    let wanted = {
        let store = app.store();
        let data = store.data();
        let tasks = store.tasks.lock().unwrap();
        let task = tasks
            .iter()
            .find(|t| t.account_id == account_id && t.id == id && t.place == Place::Terminal);
        let account = data.accounts.iter().find(|a| a.id == account_id);
        task.zip(account).map(|(task, account)| {
            let project = task
                .folder
                .as_deref()
                .and_then(|folder| copies::project(&data.projects, Path::new(folder)));
            (
                crate::launch::title(project.as_ref().map_or("", |(_, name)| name), &account.name),
                store.account_home(account_id).join(Place::Terminal.data()),
                data.settings.terminal.clone(),
            )
        })
    };
    let (Some((title, data, terminal)), id) = (wanted, id.to_owned()) else {
        return false;
    };
    let terminal = terminal
        .or_else(|| {
            crate::terminals::terminals()
                .first()
                .map(|t| t.id.to_owned())
        })
        .unwrap_or_default();
    tokio::task::spawn_blocking(move || crate::focus::show(&title, &data, &id, &terminal))
        .await
        .unwrap_or(false)
}

fn tell(app: &Core, account: &Account, task: &Task) {
    let (project, private) = {
        let store = app.store();
        let data = store.data();
        let folder = task.folder.as_deref().map(Path::new);
        let known = folder.and_then(|folder| Some(copies::project(&data.projects, folder)?.1));
        let name = known.or_else(|| {
            folder
                .and_then(Path::file_name)
                .map(|name| name.to_string_lossy().into_owned())
        });
        (name.unwrap_or_default(), data.settings.hide_private)
    };
    let what = if task.state == State::Waiting {
        "task.waiting"
    } else if task.failed.is_some() {
        "task.failed"
    } else {
        "task.ended"
    };
    let what = lang::text(app, what, &[]);
    let title = if project.is_empty() {
        what
    } else {
        format!("{project} · {what}")
    };
    let mut body = account.name.clone();
    let about = task.title.lines().next().unwrap_or_default().trim();
    if !private && !about.is_empty() {
        let short: String = about.chars().take(80).collect();
        body = format!("{body} · {short}");
    }
    let reason = task.failed.as_deref().unwrap_or_default();
    if !private && !reason.is_empty() {
        body = format!("{body}\n{reason}");
    }
    let goal = Goal::Task {
        account_id: account.id.clone(),
        id: task.id.clone(),
    };
    app.host().notify(title, body, goal);
}

#[cfg(test)]
mod tests {
    use super::{
        forget_account, mark_all_read, mark_read, record_unread, Task, UnreadTask, UNREAD_KEPT,
    };
    use crate::talks::{Place, State};

    fn sample(account: &str, id: &str, failed: Option<&str>, ended: u64) -> Task {
        Task {
            account_id: account.to_owned(),
            id: id.to_owned(),
            place: Place::Terminal,
            title: format!("Task {id}"),
            folder: None,
            state: State::Idle,
            since: ended.saturating_sub(60),
            changed: Some(ended),
            doing: None,
            canceled: false,
            failed: failed.map(str::to_owned),
            open: false,
        }
    }

    #[test]
    fn unread_tasks_deduplicate_cap_and_clear() {
        let mut list: Vec<UnreadTask> = Vec::new();
        record_unread(&mut list, &sample("a1", "t1", None, 100));
        record_unread(&mut list, &sample("a1", "t2", Some("boom"), 200));
        // Recording t1 again moves it to the front without duplicating.
        record_unread(&mut list, &sample("a1", "t1", None, 300));
        assert_eq!(list.len(), 2);
        assert_eq!(list[0].id, "t1");
        assert_eq!(list[0].ended_at, 300);
        assert_eq!(list[1].id, "t2");
        assert_eq!(list[1].failed.as_deref(), Some("boom"));

        assert!(mark_read(&mut list, "a1", Place::Terminal, "t1"));
        assert!(!mark_read(&mut list, "a1", Place::Terminal, "t1"));
        assert_eq!(list.len(), 1);

        record_unread(&mut list, &sample("a2", "t3", None, 400));
        forget_account(&mut list, "a1");
        assert_eq!(list.len(), 1);
        assert_eq!(list[0].account_id, "a2");

        for i in 0..(UNREAD_KEPT + 10) {
            record_unread(
                &mut list,
                &sample("a2", &format!("n{i}"), None, 500 + i as u64),
            );
        }
        assert_eq!(list.len(), UNREAD_KEPT);

        assert!(mark_all_read(&mut list));
        assert!(!mark_all_read(&mut list));
        assert!(list.is_empty());
    }
}
