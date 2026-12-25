//! Moves a project to another account when the current one runs out.
//!
//! Off by default, and only between accounts the user chose: Google doesn't
//! support rotating accounts and may suspend those that take part. Nothing is
//! changed outside the accounts' own homes.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::time::Duration;
use std::{fs, io};

use rusqlite::{Connection, OpenFlags};
use serde::{Deserialize, Serialize};

use crate::core::{Core, Goal};
use crate::lang::pick;
use crate::launch::Start;
use crate::model::{now, Account, Data, Problem, Project, Quota, Result, Switch};
use crate::store::Store;
use crate::{accounts, again, agy, alerts, launch, remote, talks};

/// Below this an account counts as used up.
const EMPTY: f64 = 0.05;
/// The other account needs at least this much, so projects don't move back and
/// forth between two accounts that are both almost used up.
const ENOUGH: f64 = 0.25;
pub const DATA: &str = ".gemini/antigravity-cli";
/// Switches that are remembered.
pub const KEPT: usize = 100;

#[derive(Debug, Clone, Copy, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Mode {
    #[default]
    Off,
    /// Offer the switch and wait for the user.
    Ask,
    Auto,
}

/// Which account each project could move to. Empty while this is turned off.
pub fn suggestions(data: &Data) -> HashMap<String, String> {
    if data.settings.switch_mode == Mode::Off {
        return HashMap::new();
    }
    data.projects
        .iter()
        .filter_map(|p| Some((p.id.clone(), target(data, p)?.id.clone())))
        .collect()
}

pub fn target<'a>(data: &'a Data, project: &Project) -> Option<&'a Account> {
    // The conversation is on the other system and wouldn't come along.
    if remote::place(&project.path).is_some() {
        return None;
    }
    let takes_part = |a: &&Account| data.settings.switch_accounts.contains(&a.id);
    let current = data
        .accounts
        .iter()
        .filter(takes_part)
        .find(|a| Some(&a.id) == project.account_id.as_ref())?;
    let shown = |account: &Account| {
        account
            .quota
            .as_ref()
            .map(|quota| quota.without(&data.settings.hidden_models))
    };
    let quota = shown(current)?;
    let empty: Vec<&str> = left(&quota)
        .filter(|(_, left)| *left < EMPTY)
        .map(|(name, _)| name)
        .collect();
    if empty.is_empty() {
        return None;
    }
    data.accounts
        .iter()
        .filter(takes_part)
        .filter(|a| a.id != current.id && a.problem.is_none() && !a.paused)
        // What counts is what the current account no longer has.
        .filter_map(|a| {
            let quota = shown(a)?;
            let least = empty
                .iter()
                .map(|name| {
                    left(&quota)
                        .find(|(n, _)| n == name)
                        .map_or(0.0, |(_, l)| l)
                })
                .min_by(f64::total_cmp)?;
            (least >= ENOUGH).then_some((a, least))
        })
        .max_by(|(_, a), (_, b)| a.total_cmp(b))
        .map(|(account, _)| account)
}

/// The tightest limit of each group of models.
fn left(quota: &Quota) -> impl Iterator<Item = (&str, f64)> {
    quota.groups.iter().filter_map(|group| {
        let least = group
            .buckets
            .iter()
            // A limit whose reset has passed is only waiting to be checked again.
            .map(|b| {
                if alerts::is_past(b.resets_at.as_deref()) {
                    1.0
                } else {
                    b.remaining
                }
            })
            .min_by(f64::total_cmp)?;
        Some((group.name.as_str(), least))
    })
}

/// The conversation agy last had in this folder, from its own list.
pub fn last_conversation(home: &Path, folder: &Path) -> Option<String> {
    let list = fs::read(home.join(DATA).join("cache/last_conversations.json")).ok()?;
    let list: HashMap<String, String> = serde_json::from_slice(&list).ok()?;
    let wanted =
        [Some(folder.to_owned()), folder.canonicalize().ok()].map(|p| p.map(|p| plain(&p)));
    let id = list
        .into_iter()
        .find(|(path, _)| wanted.contains(&Some(plain(Path::new(path)))))?
        .1;
    // It becomes part of a path and of a command.
    uuid::Uuid::parse_str(&id).is_ok().then_some(id)
}

/// The same folder can be written in several ways, above all on Windows.
pub fn plain(path: &Path) -> String {
    let text = path.to_string_lossy().replace('\\', "/");
    let text = text.trim_start_matches("//?/").trim_end_matches('/');
    if cfg!(windows) {
        text.to_lowercase()
    } else {
        text.to_owned()
    }
}

pub fn file(home: &Path, id: &str) -> PathBuf {
    home.join(DATA)
        .join("conversations")
        .join(format!("{id}.db"))
}

pub fn read_only(path: &Path) -> rusqlite::Result<Connection> {
    let db = Connection::open_with_flags(
        path,
        OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_NO_MUTEX,
    )?;
    db.busy_timeout(Duration::from_secs(5))?;
    Ok(db)
}

/// What two accounts have of one conversation, compared.
#[derive(Debug, Clone, Copy, PartialEq)]
enum Versions {
    /// Everything the other account has is also in this one, or it has none.
    Here,
    /// The other account went on with it, and this one didn't.
    There,
    /// Both went on. Each has something that the other one doesn't.
    Both,
}

fn compare(here: &Path, there: &Path, id: &str) -> rusqlite::Result<Versions> {
    if !file(there, id).is_file() {
        return Ok(Versions::Here);
    }
    let (here, there) = (steps(&file(here, id))?, steps(&file(there, id))?);
    let same = here.iter().zip(&there).take_while(|(a, b)| a == b).count();
    Ok(if same == there.len() {
        Versions::Here
    } else if same == here.len() {
        Versions::There
    } else {
        Versions::Both
    })
}

/// When each step of a conversation began, to the nanosecond, as agy saves it. A step keeps
/// its time when its state changes, so this tells which ones are the same in two copies.
fn steps(file: &Path) -> rusqlite::Result<Vec<Option<Vec<u8>>>> {
    let db = heal(file).and_then(|()| read_only(file))?;
    let mut query = db.prepare("select metadata from steps order by idx")?;
    let rows = query.query_map([], |row| row.get::<_, Option<Vec<u8>>>(0))?;
    rows.map(|notes| Ok(notes?.and_then(|notes| talks::part(&notes, 1).map(<[u8]>::to_vec))))
        .collect()
}

/// An agy that ended too soon can leave a journal next to a copy. Then it can't be read
/// before SQLite was allowed to write and has tidied up. It never does that while another
/// program is writing.
fn heal(file: &Path) -> rusqlite::Result<()> {
    if !file.with_extension("db-journal").is_file() {
        return Ok(());
    }
    let db = Connection::open_with_flags(file, OpenFlags::SQLITE_OPEN_READ_WRITE)?;
    db.busy_timeout(Duration::from_secs(5))?;
    db.query_row("select count(*) from sqlite_master", [], |_| Ok(()))
}

/// Copies one conversation. The original stays, so nothing is lost if the other
/// account can't open it.
pub fn copy_conversation(from: &Path, to: &Path, id: &str) -> io::Result<()> {
    let target = file(to, id);
    fs::create_dir_all(target.parent().unwrap_or(to))?;
    let part = target.with_extension("db.part");
    for extra in ["db.part", "db.part-wal", "db.part-shm", "db.part-journal"] {
        remove(&target.with_extension(extra))?;
    }
    // SQLite makes the copy, because an open terminal keeps recent messages in a
    // second file.
    let source = file(from, id);
    heal(&source)
        .and_then(|()| read_only(&source))
        .and_then(|db| {
            db.execute("vacuum into ?1", [part.to_string_lossy()])
                .map(drop)
        })
        // agy would change this itself when it looks at the copy for the first time. If it
        // ends in the middle of that, the copy can't be read any more.
        .and_then(|()| {
            Connection::open(&part)?.query_row("pragma journal_mode = wal", [], |_| Ok(()))
        })
        .map_err(io::Error::other)?;
    // These belong to the copy that is being replaced.
    for extra in ["db-wal", "db-shm", "db-journal"] {
        remove(&target.with_extension(extra))?;
    }
    fs::rename(&part, &target)?;
    // The files the conversation refers to, such as plans and images.
    let files = from.join(DATA).join("brain").join(id);
    if files.is_dir() {
        copy_folder(&files, &to.join(DATA).join("brain").join(id))?;
    }
    Ok(())
}

fn remove(path: &Path) -> io::Result<()> {
    match fs::remove_file(path) {
        Err(e) if e.kind() != io::ErrorKind::NotFound => Err(e),
        _ => Ok(()),
    }
}

fn copy_folder(from: &Path, to: &Path) -> io::Result<()> {
    fs::create_dir_all(to)?;
    for entry in fs::read_dir(from)? {
        let entry = entry?;
        let (kind, target) = (entry.file_type()?, to.join(entry.file_name()));
        if kind.is_dir() {
            copy_folder(&entry.path(), &target)?;
        } else if kind.is_file() {
            fs::copy(entry.path(), target)?;
        }
    }
    Ok(())
}

/// Forgets a removed account.
pub fn forget(data: &mut Data, id: &str) {
    data.settings.switch_accounts.retain(|other| other != id);
}

/// Projects that have a conversation to go on with.
pub fn resumable(store: &Store, data: &Data) -> Vec<String> {
    data.projects
        .iter()
        // Their conversations are on the other system.
        .filter(|project| remote::place(&project.path).is_none())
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

/// The project, and the account it can move to as far as is known now.
fn planned(app: &Core, project_id: &str) -> Result<(Project, Account)> {
    let store = app.store();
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
    Ok((project, target))
}

/// Moves the project and its last conversation, then opens it.
pub async fn switch(app: &Core, project_id: &str, auto: bool) -> Result<Account> {
    let (mut project, mut target) = planned(app, project_id)?;
    // Accounts that aren't used are only checked every few hours. Another computer may have
    // used this one up since then.
    while accounts::is_unsure(app, &target) {
        accounts::refresh(app, &target.id).await?;
        (project, target) = planned(app, project_id)?;
    }
    // Before the conversation is copied, so it can't get to somebody else.
    accounts::confirm(app, &target).await?;
    let from = project
        .account_id
        .clone()
        .ok_or_else(|| Problem::new("account_required"))?;
    let (from_home, to_home) = {
        let store = app.store();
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
        let versions = tokio::task::spawn_blocking(move || {
            let versions = compare(&from, &to, &id).map_err(io::Error::other)?;
            // Only then nothing of the other account is lost.
            if versions == Versions::Here {
                copy_conversation(&from, &to, &id)?;
            }
            io::Result::Ok(versions)
        })
        .await
        .map_err(|e| Problem::with("switch_failed", e))?
        .map_err(|e| Problem::with("switch_failed", e))?;
        if versions == Versions::Both {
            return Err(Problem::with("switch_both", &target.name));
        }
    }
    hand_over(app, &project, &target, conversation.as_deref(), auto).await?;
    Ok(target)
}

/// Gives the project to the account and opens it there.
async fn hand_over(
    app: &Core,
    project: &Project,
    target: &Account,
    conversation: Option<&str>,
    auto: bool,
) -> Result<()> {
    let from = project
        .account_id
        .clone()
        .ok_or_else(|| Problem::new("account_required"))?;
    assign(app, &project.id, &target.id)?;
    let start = conversation.map_or(Start::New, Start::Conversation);
    if let Err(problem) = launch::open_project_at(app, &project.id, start).await {
        // Not opened, so the project stays where the user last saw it.
        let _ = assign(app, &project.id, &from);
        return Err(problem);
    }
    let _ = app.update(|data| {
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
    Ok(())
}

fn assign(app: &Core, project_id: &str, account_id: &str) -> Result<()> {
    app.update(|data| {
        if let Some(project) = data.projects.iter_mut().find(|p| p.id == project_id) {
            project.account_id = Some(account_id.to_owned());
        }
        Ok(())
    })
}

/// Moves projects whose terminal is open and has finished its task.
pub async fn run_due(app: &Core) {
    const RECENT: u64 = 7 * 24 * 60 * 60;
    let due: Vec<(Project, PathBuf)> = {
        let store = app.store();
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
        let which = again::Which {
            account_id: project.account_id.clone().unwrap_or_default(),
            id: id.clone(),
        };
        if app.store().stays.lock().unwrap().contains(&which) {
            continue;
        }
        // Closed projects move when they are opened the next time.
        if state(app, &home, &id).await != Ok(State::Waiting) {
            continue;
        }
        match switch(app, &project.id, true).await {
            Ok(target) => tell(app, &project, &target),
            Err(Problem {
                code,
                detail: Some(name),
                ..
            }) if code == "switch_both" => {
                app.store().stays.lock().unwrap().insert(which);
                tell_stays(app, &project, &name);
            }
            Err(_) => {}
        }
    }
}

/// Whether opening this project should move it first.
pub fn moves_on_open(app: &Core, project_id: &str) -> bool {
    let store = app.store();
    let data = store.data();
    data.settings.switch_mode == Mode::Auto
        && data
            .projects
            .iter()
            .any(|p| p.id == project_id && target(&data, p).is_some())
}

pub fn tell(app: &Core, project: &Project, target: &Account) {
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
    let goal = Goal::Project {
        id: project.id.clone(),
    };
    app.host().notify(title, body.to_owned(), goal);
}

/// The user has to choose, and nobody clicked on anything that could show why.
fn tell_stays(app: &Core, project: &Project, target: &str) {
    let name = &project.name;
    let title = pick(
        app,
        [
            format!("{name} wasn't moved"),
            format!("{name} 没有换账号"),
            format!("{name} 沒有換帳號"),
        ],
    );
    let body = pick(
        app,
        [
            format!("{target} went on with this conversation, too. Moving it would delete that part. Choose the account yourself."),
            format!("{target} 也继续过这个对话，转移会删掉那部分内容。请自己选择账号。"),
            format!("{target} 也繼續過這個對話，轉移會刪掉那部分內容。請自己選擇帳號。"),
        ],
    );
    let goal = Goal::Project {
        id: project.id.clone(),
    };
    app.host().notify(title, body, goal);
}

#[derive(Debug, Clone, Copy, PartialEq)]
enum State {
    /// No agy has it open, or the account doesn't have it.
    Closed,
    /// Open, and waiting for the user's next message.
    Waiting,
    Working,
}

async fn state(app: &Core, home: &Path, id: &str) -> Result<State> {
    if !file(home, id).is_file() {
        return Ok(State::Closed);
    }
    if !agy::is_open(app, home, id).await? {
        return Ok(State::Closed);
    }
    let index = home.join(DATA).join("conversation_summaries.db");
    let over = read_only(&index).and_then(|db| {
        let over = format!(
            "select status = 'CASCADE_RUN_STATUS_IDLE' and not {}
             from conversation_summaries where conversation_id = ?1",
            talks::works(&db)
        );
        db.query_row(&over, [id], |row| row.get(0))
    });
    // Anything unknown counts as working, so a task is never interrupted.
    Ok(match over {
        Ok(true) => State::Waiting,
        _ => State::Working,
    })
}

/// Opens a project, on another account first when that is wanted. A message begins a new
/// conversation, so then nothing is brought along from the last one.
pub async fn open_project(app: &Core, project_id: &str, message: Option<&str>) -> Result<bool> {
    if let Some(text) = message {
        return launch::open_project_at(app, project_id, Start::Message(text)).await;
    }
    if moves_on_open(app, project_id) {
        match switch(app, project_id, true).await {
            Ok(_) => return Ok(true),
            // Each account has a part of the last conversation that the other one doesn't.
            // The new one doesn't need it.
            Err(p) if p.code == "switch_both" => {
                let (project, target) = planned(app, project_id)?;
                hand_over(app, &project, &target, None, true).await?;
                return Ok(true);
            }
            // Still working or open elsewhere: open it as it is.
            Err(p)
                if ["switch_none", "switch_working", "switch_open"].contains(&p.code.as_str()) => {}
            Err(problem) => return Err(problem),
        }
    }
    launch::open_project_at(app, project_id, Start::New).await
}

/// Opens the project where the last conversation in it ended.
pub async fn resume(app: &Core, project_id: &str) -> Result<bool> {
    let project = {
        let store = app.store();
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
    let home = app.store().account_home(account);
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
pub async fn can_resume(app: &Core, account_id: &str, id: &str) -> Result<()> {
    let account = accounts::usable(app, account_id)?;
    let home = app.store().account_home(&account.id);
    if uuid::Uuid::parse_str(id).is_err() || !file(&home, id).is_file() {
        return Err(Problem::new("conversation_gone"));
    }
    if state(app, &home, id).await? != State::Closed {
        return Err(Problem::new("conversation_open"));
    }
    Ok(())
}

/// Only accounts that still exist can take part.
pub fn check(app: &Core, ids: &mut Vec<String>) {
    ids.retain(|id| accounts::find(app, id).is_ok());
    ids.dedup();
}
