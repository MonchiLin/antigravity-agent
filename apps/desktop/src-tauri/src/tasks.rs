//! Follows what agy is at work on, and tells the user when a task in a terminal has
//! finished or waits for an answer. Reads the states agy saves about its
//! conversations, and changes nothing.

pub use antigravity_agent_core::tasks::*;
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::time::Duration;

use tauri::AppHandle;

use crate::alerts;
use crate::lang::pick;
use crate::model::{now, Account};
use crate::store::{publish, store};
use crate::talks::{self, Place, State};

const PAUSE: Duration = Duration::from_secs(3);

pub fn watch(app: &AppHandle) {
    let mut active: HashMap<Key, Active> = HashMap::new();
    let mut ended: Vec<Task> = Vec::new();
    let mut first = true;
    loop {
        let (accounts, apps, alerts) = {
            let store = store(app);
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
                    let open = match place {
                        Place::Terminal => talks::is_open(&data, &seen.id),
                        Place::App => apps.contains(&account.id),
                    };
                    if seen.working && open {
                        let task = active
                            .entry(key.clone())
                            .or_insert_with(|| begin(&account.id, place, &seen, first));
                        follow(task, &data, seen);
                        if alerts && place == Place::Terminal {
                            remind(app, account, task);
                        }
                        present.insert(key);
                    } else if let Some(mut done) = active.remove(&key) {
                        // The cancellation can come right before the end.
                        done.task.canceled |= last_step(&data, &seen.id) == Some(CANCELED);
                        // Closing the terminal ends it too, and the user did that.
                        let closed = seen.working;
                        if alerts
                            && place == Place::Terminal
                            && !done.task.canceled
                            && !closed
                            && !done.old
                            && done.seen.elapsed() >= SHORT
                        {
                            tell(app, account, &done.task, false);
                        }
                        done.task.canceled |= closed;
                        done.task.state = State::Idle;
                        done.task.changed = Some(now());
                        done.task.doing = None;
                        ended.insert(0, done.task);
                    }
                }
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
        first = false;

        let mut all: Vec<Task> = active.values().map(|a| a.task.clone()).collect();
        // Those that wait first, and of them the one that has waited longest.
        all.sort_by_key(|t| (t.state != State::Waiting, t.changed, t.since));
        all.extend(ended.iter().cloned());
        let changed = {
            let store = store(app);
            let mut shown = store.tasks.lock().unwrap();
            let changed = *shown != all;
            *shown = all;
            changed
        };
        if changed {
            publish(app);
        }
        std::thread::sleep(PAUSE);
    }
}

fn remind(app: &AppHandle, account: &Account, active: &mut Active) {
    let waited = active.waits.is_some_and(|since| since.elapsed() >= ANSWER);
    if waited && !active.told && !active.old {
        active.told = true;
        tell(app, account, &active.task, true);
    }
}

/// Brings the terminal of a task to the front, if it can be found.
pub async fn show(app: &AppHandle, account_id: &str, id: &str) -> bool {
    let wanted = {
        let store = store(app);
        let data = store.data();
        let tasks = store.tasks.lock().unwrap();
        let task = tasks
            .iter()
            .find(|t| t.account_id == account_id && t.id == id && t.place == Place::Terminal);
        let account = data.accounts.iter().find(|a| a.id == account_id);
        task.zip(account).map(|(task, account)| {
            let project = task.folder.as_deref().and_then(|folder| {
                let wanted = crate::switch::plain(Path::new(folder));
                data.projects
                    .iter()
                    .find(|p| crate::switch::plain(Path::new(&p.path)) == wanted)
            });
            (
                crate::launch::title(project.map_or("", |p| &p.name), &account.name),
                store.account_home(account_id).join(Place::Terminal.data()),
                data.settings.terminal.clone(),
            )
        })
    };
    let (Some((title, data, terminal)), id) = (wanted, id.to_owned()) else {
        return false;
    };
    let terminal = terminal
        .or_else(|| crate::launch::terminals().first().map(|t| t.id.to_owned()))
        .unwrap_or_default();
    tauri::async_runtime::spawn_blocking(move || crate::focus::show(&title, &data, &id, &terminal))
        .await
        .unwrap_or(false)
}

fn tell(app: &AppHandle, account: &Account, task: &Task, waits: bool) {
    let (project, private) = {
        let store = store(app);
        let data = store.data();
        let folder = task.folder.as_deref().map(Path::new);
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
    let about = task.title.lines().next().unwrap_or_default().trim();
    if !private && !about.is_empty() {
        let short: String = about.chars().take(80).collect();
        body = format!("{body} · {short}");
    }
    alerts::notify(app, title, body);
}
