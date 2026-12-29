//! Accounts: adding, changing and removing them, and checking their quota.

use std::collections::HashSet;
use std::ffi::OsString;
use std::fs;
use std::path::Path;
use std::time::{Duration, SystemTime};

use tokio::sync::oneshot;

use crate::core::Core;
use crate::model::{
    now, Account, AccountEdit, CreditsState, Data, PlanPrice, Problem, Project, Quota, Result,
};
use crate::share::{self, Shared};
use crate::talks::{Place, State};
use crate::{agy, alerts, desktop, git, history, proxy, remote, switch, talks, usage};

/// The account whose folder the path is in. The innermost folder decides.
pub fn for_folder<'a>(data: &'a Data, path: &str) -> Option<&'a Account> {
    let path = switch::plain(Path::new(path));
    data.accounts
        .iter()
        .flat_map(|account| account.folders.iter().map(move |folder| (account, folder)))
        .filter_map(|(account, folder)| {
            let folder = switch::plain(Path::new(folder));
            let rest = path.strip_prefix(&folder)?;
            // "work" must not match "workshop".
            (rest.is_empty() || rest.starts_with('/') || folder.ends_with('/'))
                .then_some((account, folder.len()))
        })
        .max_by_key(|(_, length)| *length)
        .map(|(account, _)| account)
}

/// Matches the account colours in packages/ui.
pub const COLORS: u8 = 6;

pub fn find(app: &Core, id: &str) -> Result<Account> {
    let store = app.store();
    let data = store.data();
    data.accounts
        .iter()
        .find(|a| a.id == id)
        .cloned()
        .ok_or_else(|| Problem::new("account_missing"))
}

pub fn find_mut<'a>(data: &'a mut Data, id: &str) -> Result<&'a mut Account> {
    data.accounts
        .iter_mut()
        .find(|a| a.id == id)
        .ok_or_else(|| Problem::new("account_missing"))
}

pub fn valid_name(name: &str) -> Result<String> {
    match name.trim() {
        "" => Err(Problem::new("name_required")),
        name => Ok(name.to_owned()),
    }
}

/// Fails when another account already uses this Google login.
/// Without empty and repeated ones, and none that is too long for the list.
pub fn valid_tags(tags: Vec<String>) -> Vec<String> {
    let mut valid: Vec<String> = Vec::new();
    for tag in tags {
        let tag: String = tag.trim().chars().take(20).collect();
        let known = |t: &String| t.to_lowercase() == tag.to_lowercase();
        if !tag.is_empty() && !valid.iter().any(known) && valid.len() < 8 {
            valid.push(tag);
        }
    }
    valid
}

pub fn check_email(data: &Data, id: &str, email: &str) -> Result<()> {
    let taken = data.accounts.iter().find(|a| {
        a.id != id
            && a.email
                .as_deref()
                .is_some_and(|e| e.eq_ignore_ascii_case(email))
    });
    match taken {
        Some(other) => Err(Problem::with("already_added", &other.name)),
        None => Ok(()),
    }
}

/// An account as it starts out.
pub fn blank(id: &str, name: &str) -> Account {
    Account {
        id: id.to_owned(),
        name: name.to_owned(),
        email: None,
        note: String::new(),
        tags: Vec::new(),
        color: 0,
        share_dev_config: true,
        share_ssh: false,
        share_skills: false,
        share_plugins: false,
        shared_mcp: Vec::new(),
        created_at: now(),
        plan: None,
        price: None,
        credits: None,
        credits_state: None,
        credits_alerted: false,
        quota: None,
        alerts: Vec::new(),
        told_problem: None,
        last_used_at: None,
        paused: false,
        git_name: String::new(),
        git_email: String::new(),
        ssh_key: None,
        folders: Vec::new(),
        proxy: String::new(),
        problem: None,
    }
}

pub fn add(app: &Core, id: &str, name: &str, email: &str) -> Result<()> {
    // The one it was signed in with.
    let proxy = app.store().new_proxies.lock().unwrap().get(id).cloned();
    app.update(|data| {
        check_email(data, id, email)?;
        let color = (0..COLORS)
            .min_by_key(|c| data.accounts.iter().filter(|a| a.color == *c).count())
            .unwrap_or_default();
        let mut account = blank(id, name);
        account.email = Some(email.to_owned());
        account.color = color;
        account.proxy = proxy.unwrap_or_default();
        data.accounts.push(account);
        Ok(())
    })
}

pub fn edit(app: &Core, id: &str, edit: AccountEdit) -> Result<()> {
    let name = valid_name(&edit.name)?;
    let (git_name, git_email) = (git::valid(&edit.git_name)?, git::valid(&edit.git_email)?);
    let proxy = proxy::valid(&edit.proxy)?;
    let current = find(app, id)?;
    // A key that has gone missing must not block other changes.
    let ssh_key = if current.ssh_key == edit.ssh_key {
        edit.ssh_key
    } else {
        git::valid_key(edit.ssh_key)?
    };
    let (home, real_home) = {
        let store = app.store();
        (store.account_home(id), store.real_home.clone())
    };
    if current.share_ssh != edit.share_ssh {
        if edit.share_ssh {
            link_ssh(&real_home, &home)?;
        } else {
            unlink_ssh(&home)?;
        }
    }
    if current.share_skills != edit.share_skills {
        share::set(&home, &real_home, Shared::Skills, edit.share_skills)?;
    }
    if current.share_plugins != edit.share_plugins {
        share::set(&home, &real_home, Shared::Plugins, edit.share_plugins)?;
    }
    let shared_mcp = if current.shared_mcp == edit.shared_mcp {
        edit.shared_mcp
    } else {
        share::set_mcp(&home, &real_home, &current.shared_mcp, &edit.shared_mcp)?
    };
    let mut folders = edit.folders;
    folders.dedup_by_key(|folder| switch::plain(Path::new(folder)));
    app.update(|data| {
        // One folder can only lead to one account.
        for other in data.accounts.iter().filter(|a| a.id != id) {
            let theirs = |folder: &&String| {
                other
                    .folders
                    .iter()
                    .any(|f| switch::plain(Path::new(f)) == switch::plain(Path::new(folder)))
            };
            if folders.iter().any(|folder| theirs(&folder)) {
                return Err(Problem::with("folder_rule_taken", &other.name));
            }
        }
        let account = find_mut(data, id)?;
        account.folders = folders;
        account.proxy = proxy;
        account.name = name;
        account.color = edit.color.min(COLORS - 1);
        account.note = edit.note.trim().to_owned();
        account.tags = valid_tags(edit.tags);
        account.price = edit.price.and_then(PlanPrice::valid);
        account.share_dev_config = edit.share_dev_config;
        account.share_ssh = edit.share_ssh;
        account.share_skills = edit.share_skills;
        account.share_plugins = edit.share_plugins;
        account.shared_mcp = shared_mcp;
        account.git_name = git_name;
        account.git_email = git_email;
        account.ssh_key = ssh_key;
        Ok(())
    })
}

pub fn mark_used(data: &mut Data, id: &str) {
    if let Ok(account) = find_mut(data, id) {
        account.last_used_at = Some(now());
    }
}

/// The account, if it may be opened.
pub fn usable(app: &Core, id: &str) -> Result<Account> {
    let account = find(app, id)?;
    if account.paused {
        return Err(Problem::with("account_paused", &account.name));
    }
    Ok(account)
}

pub fn pause(app: &Core, id: &str, paused: bool) -> Result<()> {
    if paused && desktop::is_running(&app.store().account_home(id)) {
        return Err(Problem::new("account_in_use"));
    }
    app.update(|data| {
        let account = find_mut(data, id)?;
        account.paused = paused;
        // What was told before is old news by the time it is used again.
        account.alerts.clear();
        account.credits_alerted = false;
        Ok(())
    })?;
    if !paused {
        refresh_in_background(app, id.to_owned());
    }
    Ok(())
}

/// Puts an account in another place in the list. The tray uses the same order.
pub fn reorder(app: &Core, id: &str, to: usize) -> Result<()> {
    app.update(|data| {
        let from = data
            .accounts
            .iter()
            .position(|a| a.id == id)
            .ok_or_else(|| Problem::new("account_missing"))?;
        let account = data.accounts.remove(from);
        let to = to.min(data.accounts.len());
        data.accounts.insert(to, account);
        Ok(())
    })
}

fn is_link(path: &Path) -> bool {
    // True for symbolic links and for Windows directory junctions.
    fs::symlink_metadata(path).is_ok_and(|m| m.file_type().is_symlink())
}

fn link_ssh(real_home: &Path, home: &Path) -> Result<()> {
    let (source, link) = (real_home.join(".ssh"), home.join(".ssh"));
    if !source.is_dir() {
        return Err(Problem::new("ssh_missing"));
    }
    if is_link(&link) {
        return Ok(());
    }
    if link.exists() {
        return Err(Problem::new("ssh_exists"));
    }
    #[cfg(windows)]
    let linked = junction::create(&source, &link);
    #[cfg(unix)]
    let linked = std::os::unix::fs::symlink(&source, &link);
    linked.map_err(|e| Problem::with("storage", e))
}

/// Removes the link only. The real `~/.ssh` is never touched.
fn unlink_ssh(home: &Path) -> Result<()> {
    let link = home.join(".ssh");
    if !is_link(&link) {
        return Ok(());
    }
    #[cfg(windows)]
    let removed = fs::remove_dir(&link);
    #[cfg(unix)]
    let removed = fs::remove_file(&link);
    removed.map_err(|e| Problem::with("storage", e))
}

/// Removes an account. What it used stays in the statistics if `keep` says so.
pub async fn remove(app: &Core, id: &str, keep: bool) -> Result<()> {
    find(app, id)?;
    let home = app.store().account_home(id);
    let mut numbers = String::new();
    if home.exists() {
        agy::stop_server(app, &home).await;
        // Renaming fails while a terminal still uses the folder, so nothing is
        // half deleted.
        let leaving = home.with_file_name(format!("{id}.removed"));
        fs::rename(&home, &leaving).map_err(|e| Problem::with("account_in_use", e))?;
        if let Err(problem) = unlink_ssh(&leaving) {
            let _ = fs::rename(&leaving, &home);
            return Err(problem);
        }
        if let Err(problem) = remove_sign_in(&leaving) {
            let _ = fs::rename(&leaving, &home);
            return Err(problem);
        }
        if keep {
            let from = leaving.clone();
            let read = tokio::task::spawn_blocking(move || usage::of_account(&from)).await;
            numbers = match read.map_err(std::io::Error::other).flatten() {
                Ok(numbers) => numbers,
                Err(e) => {
                    let _ = fs::rename(&leaving, &home);
                    return Err(Problem::with("storage", e));
                }
            };
        }
        // Conversations stay recoverable from the recycle bin.
        if recycle(&leaving).is_err() {
            // Under the other name nobody would find them again.
            let _ = fs::rename(&leaving, &home);
            return Err(Problem::with("trash_failed", home.display()));
        }
    }
    let kept = usage::keep_removed(&app.store().root, &numbers);
    app.update(|data| {
        data.accounts.retain(|a| a.id != id);
        switch::forget(data, id);
        for project in &mut data.projects {
            if project.account_id.as_deref() == Some(id) {
                project.account_id = None;
            }
        }
        Ok(())
    })?;
    kept.map_err(|e| Problem::with("storage", e))
}

/// Moves a folder to the recycle bin.
fn recycle(folder: &Path) -> std::result::Result<(), trash::Error> {
    #[allow(unused_mut)]
    let mut bin = trash::TrashContext::default();
    // Otherwise the Finder does it, and macOS asks whether this app may control it.
    #[cfg(target_os = "macos")]
    trash::macos::TrashContextExtMacos::set_delete_method(
        &mut bin,
        trash::macos::DeleteMethod::NsFileManager,
    );
    bin.delete(folder)
}

/// Deletes only this home's copy. `agy logout` isn't used, because an imported
/// account shares its Google sign-in with the agy it was copied from.
pub fn remove_sign_in(home: &Path) -> Result<()> {
    let gemini = home.join(".gemini");
    for dir in [gemini.join("antigravity-cli"), gemini] {
        for entry in fs::read_dir(dir).into_iter().flatten().flatten() {
            if entry.file_name().to_string_lossy().contains("oauth-token") {
                fs::remove_file(entry.path()).map_err(|e| Problem::with("storage", e))?;
            }
        }
    }
    // Last, because an open app locks its window data and the sign-in has to go anyway.
    desktop::remove_window_data(home).map_err(|e| Problem::with("storage", e))
}

/// The files with agy's sign-in: their names and sizes, and when they were written. What is in
/// them is nobody's business.
pub type SignIn = Vec<(OsString, u64, Option<SystemTime>)>;

fn sign_in(home: &Path) -> SignIn {
    let files = fs::read_dir(home.join(".gemini/antigravity-cli"));
    let mut found: SignIn = files
        .into_iter()
        .flatten()
        .flatten()
        .filter(|entry| entry.file_name().to_string_lossy().contains("oauth-token"))
        .filter_map(|entry| {
            let meta = entry.metadata().ok()?;
            Some((entry.file_name(), meta.len(), meta.modified().ok()))
        })
        .collect();
    found.sort();
    found
}

/// Whether agy has saved a sign-in here.
pub fn has_sign_in(home: &Path) -> bool {
    sign_in(home).iter().any(|(_, size, _)| *size > 0)
}

/// agy is signed in with another Google account than the one that belongs here. The detail
/// is its address.
const OTHER: &str = "wrong_account";

/// What was last known about that. It counts until agy says something else.
pub fn check_known(account: &Account) -> Result<()> {
    match &account.problem {
        Some(problem) if problem.code == OTHER => Err(problem.clone()),
        _ => Ok(()),
    }
}

/// Makes sure that agy is still signed in as this account. The user can sign out in a terminal
/// and choose another Google account there, and agy doesn't say whose quota it shows.
async fn check_sign_in(app: &Core, account: &Account, home: &Path) -> Result<()> {
    let saved = sign_in(home);
    let Some(email) = &account.email else {
        return Ok(());
    };
    if !saved.iter().any(|(_, size, _)| *size > 0) {
        return Ok(());
    }
    let known = {
        let all = app.store().signed_in.lock().unwrap();
        all.get(&account.id)
            .filter(|(of, _)| *of == saved)
            .map(|(_, who)| who.clone())
    };
    let who = match known {
        Some(who) => who,
        None => {
            // Without an answer nothing new is known.
            let Ok(who) = agy::email(app, home).await else {
                return check_known(account);
            };
            // Otherwise it was renewed meanwhile, or somebody signed in again, and the answer
            // may be about the one before.
            if sign_in(home) == saved {
                let mut all = app.store().signed_in.lock().unwrap();
                all.insert(account.id.clone(), (saved, who.clone()));
            }
            who
        }
    };
    if who.eq_ignore_ascii_case(email) {
        Ok(())
    } else {
        Err(Problem::with(OTHER, who))
    }
}

/// Has to hold before something is opened with the account.
pub async fn confirm(app: &Core, account: &Account) -> Result<()> {
    /// Nobody waits longer than this for a terminal, so then what was known before counts.
    const PATIENCE: Duration = Duration::from_secs(5);
    let (done, answer) = oneshot::channel();
    let (work, asked) = (app.clone(), account.clone());
    // On its own, because agy may be saving a renewed sign-in when the time is up.
    app.spawn(async move {
        let home = work.store().account_home(&asked.id);
        let _ = done.send(check_sign_in(&work, &asked, &home).await);
    });
    let answer = match tokio::time::timeout(PATIENCE, answer).await {
        Ok(Ok(answer)) => answer,
        _ => check_known(account),
    };
    let Err(problem) = answer else {
        if check_known(account).is_err() {
            // Solved in a terminal, so its quota can be checked again.
            refresh_in_background(app, account.id.clone());
        }
        return Ok(());
    };
    // The account's page then says how to solve it.
    app.update(|data| {
        let now = find_mut(data, &account.id)?;
        if now.email == account.email {
            now.problem = Some(problem);
        }
        Ok(())
    })?;
    Err(Problem::with("account_other", &account.name))
}

/// When agy can't renew the sign-in without a connection, it asks for the quota as if
/// there was none. Only its sign-in status tells the two apart.
async fn quota(app: &Core, home: &Path) -> Result<Quota> {
    let answer = agy::quota(app, home).await;
    if !answer.as_ref().is_err_and(|p| p.code == "signed_out") {
        return answer;
    }
    match agy::email(app, home).await {
        // The connection is back by now.
        Ok(_) => agy::quota(app, home).await,
        Err(why) if why.is_offline() => Err(why),
        Err(_) => answer,
    }
}

/// The quota, if agy is signed in as this account all the while.
async fn own_quota(app: &Core, account: &Account, home: &Path) -> Result<Quota> {
    check_sign_in(app, account, home).await?;
    let quota = quota(app, home).await?;
    check_sign_in(app, account, home).await?;
    Ok(quota)
}

pub async fn refresh(app: &Core, id: &str) -> Result<()> {
    let account = find(app, id)?;
    let email = account.email.clone();
    // Not this account's problem, so it isn't stored with the account.
    agy::ready(app).await?;
    {
        let store = app.store();
        if !store.refreshing.lock().unwrap().insert(id.to_owned()) {
            return Ok(());
        }
        store.attempts.lock().unwrap().insert(id.to_owned(), now());
    }
    app.publish();
    let home = app.store().account_home(id);
    let result = own_quota(app, &account, &home).await;
    // Plans rarely change, so one look a day is enough.
    let due = result.is_ok() && plan_is_due(app, id);
    let plan = if due {
        agy::plan(app, &home).await
    } else {
        None
    };
    // Credits are only used up while a limit is reached, so that is when the
    // number changes. Also retry on the next check if the previous read failed.
    let current = find(app, id)?;
    let spending = result
        .as_ref()
        .is_ok_and(|quota| quota.lowest().is_some_and(|left| left < 0.01))
        && current.credits.is_some_and(|left| left > 0.0);
    let unreadable = matches!(current.credits_state, Some(CreditsState::Unreadable { .. }));
    let credits_check = if result.is_ok() && (due || spending || unreadable) {
        Some(agy::credits(app, &home).await)
    } else {
        None
    };
    app.store().refreshing.lock().unwrap().remove(id);
    let mut news = Vec::new();
    let mut credits_news: Option<(f64, u32)> = None;
    let mut trouble = false;
    let account = app.update(|data| {
        let wanted = data.settings.quota_alerts;
        let wanted_credits = data.settings.credits_alerts;
        let credits_threshold = data.settings.credits_alert_threshold;
        let concerned = data.settings.account_alerts;
        let hidden = data.settings.hidden_models.clone();
        let levels = data.settings.levels();
        let account = find_mut(data, id)?;
        if account.email != email {
            // It was signed in with another Google account meanwhile, so this is old news.
            return Ok(None);
        }
        match result {
            Ok(mut quota) => {
                history::record(&home, &mut quota);
                // Kept up to date while turned off, so turning it on again
                // doesn't bring up old news.
                let before = account.quota.as_ref().map(|quota| quota.updated_at);
                let shown = quota.without(&hidden);
                let all = alerts::update(&mut account.alerts, &shown, levels, before);
                if wanted {
                    news = all;
                }
                account.quota = Some(quota);
                account.problem = None;
                if let Some(checked) = credits_check {
                    let checked_at = now();
                    let next_state = match checked {
                        Ok(Some(amount)) => {
                            account.credits = Some(amount);
                            CreditsState::Available { amount, checked_at }
                        }
                        Ok(None) => {
                            account.credits = None;
                            CreditsState::Unsupported { checked_at }
                        }
                        Err(_) => CreditsState::Unreadable { checked_at },
                    };
                    account.credits_state = Some(next_state);
                    let low = alerts::update_credits(
                        &mut account.credits_alerted,
                        account.credits_state,
                        credits_threshold,
                    );
                    if wanted_credits {
                        credits_news = low.map(|amount| (amount, credits_threshold));
                    }
                }
                // Keep the last known plan when agy doesn't report one.
                if plan.is_some() {
                    if account.plan != plan {
                        agy::forget_models(&home);
                    }
                    account.plan = plan;
                }
            }
            // Keep the last known numbers next to the problem.
            Err(problem) => account.problem = Some(problem),
        }
        // Also kept up to date while turned off.
        trouble = alerts::is_new_problem(account) && concerned;
        Ok(Some(account.clone()))
    })?;
    let Some(account) = account else {
        refresh_in_background(app, id.to_owned());
        return Ok(());
    };
    alerts::show(app, &account, &news);
    if let Some((amount, threshold)) = credits_news {
        alerts::show_credits(app, &account, amount, threshold);
    }
    if trouble {
        alerts::show_problem(app, &account);
    }
    // Ready for the next project or conversation that opens with a certain model.
    let wanted = {
        let store = app.store();
        let data = store.data();
        let mine = |p: &Project| p.account_id.as_deref() == Some(id);
        data.projects.iter().any(mine) || data.settings.switch_accounts.iter().any(|a| a == id)
    };
    if wanted && account.problem.is_none() {
        // Takes long, and the next account shouldn't have to wait for it.
        let work = app.clone();
        app.spawn(async move {
            let _ = agy::models(&work, &home).await;
        });
    }
    Ok(())
}

/// Google's page for verifying the account or appealing. Without an account it
/// belongs to the sign-in that just failed.
pub async fn help_link(app: &Core, id: Option<&str>) -> Result<Option<String>> {
    let Some(id) = id else {
        return Ok(app.store().sign_in_link.lock().unwrap().clone());
    };
    let known = |app: &Core| Ok(find(app, id)?.problem.and_then(|p| p.link));
    if let Some(link) = known(app)? {
        return Ok(Some(link));
    }
    // Links aren't saved, so after a restart agy is asked for it again.
    refresh(app, id).await?;
    known(app)
}

fn plan_due_at(last: Option<u64>, current: u64) -> bool {
    const DAY: u64 = 24 * 60 * 60;
    last.is_none_or(|at| at > current || current - at >= DAY)
}

fn plan_is_due(app: &Core, id: &str) -> bool {
    let store = app.store();
    let mut checks = store.plan_checks.lock().unwrap();
    let current = now();
    let due = plan_due_at(checks.get(id).copied(), current);
    if due {
        checks.insert(id.to_owned(), current);
    }
    due
}

pub fn refresh_in_background(app: &Core, id: String) {
    let app = app.clone();
    let work = app.clone();
    work.spawn(async move {
        let _ = refresh(&app, &id).await;
    });
}

pub async fn refresh_all(app: &Core) {
    let ids: Vec<String> = app
        .store()
        .data()
        .accounts
        .iter()
        .filter(|a| !a.paused)
        .map(|a| a.id.clone())
        .collect();
    for id in ids {
        let _ = refresh(app, &id).await;
    }
}

/// The latest valid check or attempt time. Timestamps in the future happen when the
/// computer's clock was set back and say nothing about when the account was last checked.
fn last_valid(current: u64, checked: u64, tried: u64) -> Option<u64> {
    [checked, tried]
        .into_iter()
        .filter(|&at| at > 0 && at <= current)
        .max()
}

fn check_elapsed(current: u64, checked: u64, tried: u64, seconds: u64, strict: bool) -> bool {
    match last_valid(current, checked, tried) {
        None => true,
        Some(last) if strict => current - last > seconds,
        Some(last) => current - last >= seconds,
    }
}

/// Checks accounts one at a time once their last check is old enough.
/// Whether the numbers of an account are older than the user wants them to be, and nobody
/// has tried to get new ones. Without automatic checks the user looks after that.
pub fn is_unsure(app: &Core, account: &Account) -> bool {
    let minutes = app.store().data().settings.refresh_minutes;
    let checked = account.quota.as_ref().map_or(0, |q| q.updated_at);
    let tried = app
        .store()
        .attempts
        .lock()
        .unwrap()
        .get(&account.id)
        .copied()
        .unwrap_or(0);
    minutes > 0 && check_elapsed(now(), checked, tried, minutes * 60, true)
}

/// Whether agy or the desktop app answered in this home since a time.
fn has_answered(home: &Path, since: u64) -> bool {
    Place::ALL
        .iter()
        // The time of the file says nothing, because looking up the quota changes it.
        .filter_map(|place| talks::last_change(&home.join(place.data())))
        .any(|at| at >= since)
}

pub async fn refresh_due(app: &Core) {
    if app.store().data().settings.refresh_minutes == 0 || agy::ready(app).await.is_err() {
        return;
    }
    // Google needs a moment to count what a task used, in seconds.
    const COUNTED: u64 = 20;
    /// Minutes between the checks of an account that isn't used here. It can be in use on
    /// another computer.
    const UNUSED: u64 = 4 * 60;
    /// How long a project on another system counts as in use after it was opened.
    const AWAY: u64 = 24 * 60 * 60;
    let in_sight = app.host().in_sight();
    let due: Vec<String> = {
        let store = app.store();
        let ended: Vec<(String, u64)> = store
            .tasks
            .lock()
            .unwrap()
            .iter()
            .filter(|task| task.state == State::Idle)
            .filter_map(|task| Some((task.account_id.clone(), task.changed? + COUNTED)))
            .collect();
        let working: HashSet<String> = store
            .tasks
            .lock()
            .unwrap()
            .iter()
            .filter(|task| task.state != State::Idle)
            .map(|task| task.account_id.clone())
            .collect();
        let running = store.running.lock().unwrap().clone();
        let data = store.data();
        let current = now();
        let minutes = data.settings.refresh_minutes;
        let attempts = store.attempts.lock().unwrap();
        // Where agy runs on another system, nothing can be seen of it here.
        let away = |a: &Account| {
            data.projects.iter().any(|p| {
                p.account_id.as_deref() == Some(a.id.as_str())
                    && remote::place(&p.path).is_some()
                    && p.last_opened_at
                        .is_some_and(|at| at <= current && current - at < AWAY)
            })
        };
        data.accounts
            .iter()
            .filter(|a| !a.paused)
            // These don't go away by asking again. A sign-in that is still there gets one
            // look after each start, because the user may have renewed it in a terminal.
            .filter(|a| match a.problem.as_ref().map(|p| p.code.as_str()) {
                Some("signed_out") => {
                    !attempts.contains_key(&a.id) && has_sign_in(&store.account_home(&a.id))
                }
                Some("blocked" | "region" | "verify") => false,
                _ => true,
            })
            .filter(|a| {
                let checked = a.quota.as_ref().map_or(0, |q| q.updated_at);
                let tried = attempts.get(&a.id).copied().unwrap_or(0);
                let Some(last) = last_valid(current, checked, tried) else {
                    return true;
                };
                // The last answers may not have been counted yet at the last check.
                let since = last.saturating_sub(COUNTED);
                let busy = in_sight
                    || working.contains(&a.id)
                    || running.contains(&a.id)
                    || away(a)
                    || has_answered(&store.account_home(&a.id), since)
                    // The user's own agy can have the same Google account. Which one it has
                    // isn't known.
                    || has_answered(&store.real_home, since);
                let usual = if busy { minutes } else { minutes.max(UNUSED) };
                // Right after waking up there is often no connection yet.
                let offline = a.problem.as_ref().is_some_and(Problem::is_offline);
                let wait = if offline { minutes.min(2) } else { usual };
                // A limit that has just reset is worth another look at once.
                let reset = a.quota.as_ref().is_some_and(Quota::has_reset);
                let wait = if reset { wait.min(2) } else { wait };
                // A task can have used up a good part of the quota since then.
                let used = |(id, at): &(String, u64)| *id == a.id && *at > last && *at <= current;
                let wait = if ended.iter().any(used) {
                    wait.min(3)
                } else {
                    wait
                };
                current - last >= wait * 60
            })
            .map(|a| a.id.clone())
            .collect()
    };
    for id in due {
        let _ = refresh(app, &id).await;
    }
}

#[cfg(test)]
mod tests {
    use super::{check_elapsed, last_valid, plan_due_at};

    const HOUR: u64 = 60 * 60;
    const YEAR: u64 = 365 * 24 * HOUR;
    const NOW: u64 = 1_800_000_000;

    #[test]
    fn future_checks_are_ignored() {
        assert_eq!(last_valid(NOW, 0, 0), None);
        assert_eq!(last_valid(NOW, NOW + 8 * HOUR, 0), None);
        assert_eq!(last_valid(NOW, NOW + 13 * HOUR, 0), None);
        assert_eq!(last_valid(NOW, NOW + YEAR, 0), None);
        assert_eq!(last_valid(NOW, NOW - HOUR, 0), Some(NOW - HOUR));
    }

    #[test]
    fn recent_attempt_prevents_immediate_retry_when_quota_timestamp_is_in_future() {
        let checked = NOW + 8 * HOUR;
        assert!(check_elapsed(NOW, checked, 0, 15 * 60, false));
        // After a failed attempt at NOW, the next tick 30s later waits for the retry interval.
        assert!(!check_elapsed(NOW + 30, checked, NOW, 2 * 60, false));
        assert!(check_elapsed(NOW + 2 * 60, checked, NOW, 2 * 60, false));
        // If the clock is set back again so the attempt is also in the future, check again.
        assert!(check_elapsed(NOW - 60, checked, NOW, 15 * 60, false));
    }

    #[test]
    fn unsure_treats_future_check_as_stale() {
        assert!(check_elapsed(NOW, NOW + 8 * HOUR, 0, 15 * 60, true));
        assert!(!check_elapsed(NOW, NOW - 15 * 60, 0, 15 * 60, true));
        assert!(check_elapsed(NOW, NOW - 15 * 60 - 1, 0, 15 * 60, true));
    }

    #[test]
    fn plan_check_runs_again_when_last_check_is_in_future() {
        assert!(plan_due_at(None, NOW));
        assert!(!plan_due_at(Some(NOW - HOUR), NOW));
        assert!(plan_due_at(Some(NOW - 24 * HOUR), NOW));
        assert!(plan_due_at(Some(NOW + 8 * HOUR), NOW));
    }
}
