//! Moves a project to another account when the current one runs out.
//!
//! Off by default, and only between accounts the user chose: Google doesn't
//! support rotating accounts and may suspend those that take part. Nothing is
//! changed outside the accounts' own homes.

pub use antigravity_agent_core::switch::*;
use std::path::{Path, PathBuf};

use tauri::AppHandle;

use crate::lang::pick;
use crate::launch::Start;
use crate::model::{now, Account, Data, Problem, Project, Result, Switch};
use crate::store::{store, update, Store};
use crate::{accounts, agy, alerts, launch};

/// Moves the project and its last conversation, then opens it.
pub async fn switch(app: &AppHandle, project_id: &str, auto: bool) -> Result<Account> {
    let (project, target) = {
        let store = store(app);
        let data = store.data();
        let project = data
            .projects
            .iter()
            .find(|p| p.id == project_id)
            .cloned()
            .ok_or_else(|| Problem::new("project_missing"))?;
        let target = target(&data, &project)
            .cloned()
            .ok_or_else(|| Problem::new("switch_none"))?;
        (project, target)
    };
    let from = project
        .account_id
        .clone()
        .ok_or_else(|| Problem::new("account_required"))?;
    let (from_home, to_home) = {
        let store = store(app);
        (store.account_home(&from), store.account_home(&target.id))
    };
    let conversation = last_conversation(&from_home, Path::new(&project.path));
    if let Some(id) = &conversation {
        if state(app, &from_home, id).await? == State::Working {
            return Err(Problem::new("switch_working"));
        }
        if state(app, &to_home, id).await? != State::Closed {
            return Err(Problem::with("switch_open", &target.name));
        }
        let (from, to, id) = (from_home.clone(), to_home.clone(), id.clone());
        tauri::async_runtime::spawn_blocking(move || copy_conversation(&from, &to, &id))
            .await
            .map_err(|e| Problem::with("switch_failed", e))?
            .map_err(|e| Problem::with("switch_failed", e))?;
    }
    assign(app, project_id, &target.id)?;
    let start = conversation
        .as_deref()
        .map_or(Start::New, Start::Conversation);
    if let Err(problem) = launch::open_project_at(app, project_id, start).await {
        // Not opened, so the project stays where the user last saw it.
        let _ = assign(app, project_id, &from);
        return Err(problem);
    }
    let _ = update(app, |data| {
        let old = data.accounts.iter().find(|a| a.id == from);
        let entry = Switch {
            at: now(),
            project: project.name.clone(),
            from: old.map_or_else(String::new, |a| a.name.clone()),
            to: target.name.clone(),
            left: old
                .and_then(|a| a.quota.as_ref())
                .and_then(|q| q.without(&data.settings.hidden_models).lowest()),
            auto,
            conversation: conversation.is_some(),
        };
        data.switches.insert(0, entry);
        data.switches.truncate(KEPT);
        Ok(())
    });
    Ok(target)
}

fn assign(app: &AppHandle, project_id: &str, account_id: &str) -> Result<()> {
    update(app, |data| {
        if let Some(project) = data.projects.iter_mut().find(|p| p.id == project_id) {
            project.account_id = Some(account_id.to_owned());
        }
        Ok(())
    })
}

/// Moves projects whose terminal is open and has finished its task.
pub async fn run_due(app: &AppHandle) {
    const RECENT: u64 = 7 * 24 * 60 * 60;
    let due: Vec<(Project, PathBuf)> = {
        let store = store(app);
        let data = store.data();
        if data.settings.switch_mode != Mode::Auto {
            return;
        }
        data.projects
            .iter()
            .filter(|p| {
                p.last_opened_at
                    .is_some_and(|at| now().saturating_sub(at) < RECENT)
            })
            .filter(|p| target(&data, p).is_some())
            .filter_map(|p| Some((p.clone(), store.account_home(p.account_id.as_ref()?))))
            .collect()
    };
    for (project, home) in due {
        let Some(id) = last_conversation(&home, Path::new(&project.path)) else {
            continue;
        };
        // Closed projects move when they are opened the next time.
        if state(app, &home, &id).await != Ok(State::Waiting) {
            continue;
        }
        if let Ok(target) = switch(app, &project.id, true).await {
            tell(app, &project, &target);
        }
    }
}

/// Whether opening this project should move it first.
pub fn moves_on_open(app: &AppHandle, project_id: &str) -> bool {
    let store = store(app);
    let data = store.data();
    data.settings.switch_mode == Mode::Auto
        && data
            .projects
            .iter()
            .any(|p| p.id == project_id && target(&data, p).is_some())
}

pub fn tell(app: &AppHandle, project: &Project, target: &Account) {
    let (name, account) = (&project.name, &target.name);
    let title = pick(
        app,
        [
            format!("{name} now uses {account}"),
            format!("{name} 已换到 {account}"),
            format!("{name} 已換到 {account}"),
        ],
    );
    let body = pick(
        app,
        [
            "The previous account ran out. Continue in the new terminal and close the old one.",
            "原来的账号额度不足。请在新终端里继续，旧终端可以关闭。",
            "原來的帳號額度不足。請在新終端機裡繼續，舊終端機可以關閉。",
        ],
    );
    alerts::notify(app, title, body.to_owned());
}

#[derive(Debug, Clone, Copy, PartialEq)]
enum State {
    /// No agy has it open, or the account doesn't have it.
    Closed,
    /// Open, and waiting for the user's next message.
    Waiting,
    Working,
}

async fn state(app: &AppHandle, home: &Path, id: &str) -> Result<State> {
    if !file(home, id).is_file() {
        return Ok(State::Closed);
    }
    if !agy::is_open(app, home, id).await? {
        return Ok(State::Closed);
    }
    let index = home.join(DATA).join("conversation_summaries.db");
    let status = read_only(&index).and_then(|db| {
        db.query_row(
            "select status from conversation_summaries where conversation_id = ?1",
            [id],
            |row| row.get::<_, String>(0),
        )
    });
    // Anything unknown counts as working, so a task is never interrupted.
    Ok(match status.as_deref() {
        Ok("CASCADE_RUN_STATUS_IDLE") => State::Waiting,
        _ => State::Working,
    })
}

/// Opens a project, on another account first when that is wanted.
pub async fn open_project(app: &AppHandle, project_id: &str) -> Result<bool> {
    if moves_on_open(app, project_id) {
        match switch(app, project_id, true).await {
            Ok(_) => return Ok(true),
            // Still working or open elsewhere: open it as it is.
            Err(p)
                if ["switch_none", "switch_working", "switch_open"].contains(&p.code.as_str()) => {}
            Err(problem) => return Err(problem),
        }
    }
    launch::open_project_at(app, project_id, Start::New).await
}

/// Opens the project where the last conversation in it ended.
pub async fn resume(app: &AppHandle, project_id: &str) -> Result<bool> {
    let project = {
        let store = store(app);
        let data = store.data();
        data.projects
            .iter()
            .find(|p| p.id == project_id)
            .cloned()
            .ok_or_else(|| Problem::new("project_missing"))?
    };
    let account = project
        .account_id
        .as_deref()
        .ok_or_else(|| Problem::new("account_required"))?;
    let home = store(app).account_home(account);
    let id = last_conversation(&home, Path::new(&project.path))
        .filter(|id| file(&home, id).is_file())
        .ok_or_else(|| Problem::new("no_conversation"))?;
    // Two terminals in one conversation would get in each other's way.
    if state(app, &home, &id).await? != State::Closed {
        return Err(Problem::new("conversation_open"));
    }
    launch::open_project_at(app, project_id, Start::Conversation(&id)).await
}

/// Whether a conversation of the account can be opened now.
pub async fn can_resume(app: &AppHandle, account_id: &str, id: &str) -> Result<()> {
    let account = accounts::usable(app, account_id)?;
    let home = store(app).account_home(&account.id);
    if uuid::Uuid::parse_str(id).is_err() || !file(&home, id).is_file() {
        return Err(Problem::new("conversation_gone"));
    }
    if state(app, &home, id).await? != State::Closed {
        return Err(Problem::new("conversation_open"));
    }
    Ok(())
}

/// Projects that have a conversation to go on with.
pub fn resumable(store: &Store, data: &Data) -> Vec<String> {
    data.projects
        .iter()
        // Their conversations are on the other system.
        .filter(|project| crate::remote::place(&project.path).is_none())
        .filter(|project| {
            project.account_id.as_deref().is_some_and(|account| {
                let home = store.account_home(account);
                last_conversation(&home, Path::new(&project.path))
                    .is_some_and(|id| file(&home, &id).is_file())
            })
        })
        .map(|project| project.id.clone())
        .collect()
}

/// Only accounts that still exist can take part.
pub fn check(app: &AppHandle, ids: &mut Vec<String>) {
    ids.retain(|id| accounts::find(app, id).is_ok());
    ids.dedup();
}
