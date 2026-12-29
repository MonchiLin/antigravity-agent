mod hotkey;
mod news;
mod notify;
mod shortcut;
mod store;
mod tray;
mod window;

use antigravity_agent_core::core::Goal;
use antigravity_agent_core::store::Store;
use antigravity_agent_core::{
    accounts, again, agents, agy, alerts, backup, commits, copies, desktop, editors, health,
    history, lang, launch, leftovers, local, messages, model, permissions, plugins, remote, report,
    rules, search, share, signin, switch, talks, tasks, usage,
};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::Ordering;
use std::sync::{LazyLock, Mutex};
use std::time::Duration;

use tauri::{AppHandle, Manager, RunEvent, WindowEvent};
use tauri_plugin_autostart::ManagerExt;
use tauri_plugin_opener::OpenerExt;
use uuid::Uuid;

use antigravity_agent_core::model::{
    AccountEdit, Effort, Model, PermissionMode, Problem, Project, RemovedProject, Result, Settings,
    Snapshot,
};
use store::{core, publish, shell, snapshot, store, update};

/// Given when the system starts the app at login.
const IN_TRAY: &str = "--in-tray";
const RELEASES: &str = "https://github.com/MonchiLin/antigravity-agent/releases";
const DOWNLOAD_PAGE: &str = "https://antigravity.google/download";

#[tauri::command]
fn get_state(app: AppHandle) -> Snapshot {
    snapshot(&app)
}

/// Keeps Google's page for a failed sign-in, which has no account to keep it.
fn sign_in_result<T>(app: &AppHandle, result: Result<T>) -> Result<T> {
    *store(app).sign_in_link.lock().unwrap() = result
        .as_ref()
        .err()
        .and_then(|problem| problem.link.clone());
    result
}

#[tauri::command]
async fn start_sign_in(
    app: AppHandle,
    account_id: Option<String>,
    name: String,
    proxy: String,
) -> Result<signin::Started> {
    let started = signin::start(core(&app), account_id, name, &proxy).await;
    sign_in_result(&app, started)
}

#[tauri::command]
async fn import_local_sign_in(app: AppHandle, name: String, proxy: String) -> Result<String> {
    sign_in_result(&app, local::import(core(&app), &name, &proxy).await)
}

#[tauri::command]
async fn open_sign_in_page(app: AppHandle) -> Result<()> {
    signin::open_browser(core(&app)).await
}

#[tauri::command]
async fn finish_sign_in(app: AppHandle, session_id: String, code: String) -> Result<String> {
    sign_in_result(&app, signin::finish(core(&app), &session_id, &code).await)
}

#[tauri::command]
async fn cancel_sign_in(app: AppHandle) {
    signin::cancel(core(&app)).await
}

#[tauri::command]
async fn edit_account(app: AppHandle, id: String, edit: AccountEdit) -> Result<()> {
    accounts::edit(core(&app), &id, edit)
}

/// Sets the account aside, or takes it back into use.
#[tauri::command]
async fn pause_account(app: AppHandle, id: String, paused: bool) -> Result<()> {
    accounts::pause(core(&app), &id, paused)
}

#[tauri::command]
async fn move_account(app: AppHandle, id: String, to: usize) -> Result<()> {
    accounts::reorder(core(&app), &id, to)
}

#[tauri::command]
async fn list_mcp_servers(app: AppHandle, id: String) -> Result<Vec<share::McpServer>> {
    let account = accounts::find(core(&app), &id)?;
    let store = store(&app);
    share::mcp_servers(
        &store.account_home(&id),
        &store.real_home,
        &account.shared_mcp,
    )
}

#[tauri::command]
async fn remove_account(app: AppHandle, id: String, keep_usage: bool) -> Result<()> {
    accounts::remove(core(&app), &id, keep_usage).await
}

/// Deletes the numbers of removed accounts.
#[tauri::command]
async fn forget_removed(app: AppHandle) -> Result<()> {
    usage::forget_removed(&store(&app).root).map_err(|e| Problem::with("storage", e))
}

#[tauri::command]
async fn refresh_account(app: AppHandle, id: String) -> Result<()> {
    accounts::refresh(core(&app), &id).await
}

#[tauri::command]
async fn refresh_all(app: AppHandle) {
    accounts::refresh_all(core(&app)).await
}

#[tauri::command]
async fn add_project(app: AppHandle, path: String) -> Result<String> {
    if !Path::new(&path).is_dir() {
        return Err(Problem::with("folder_missing", &path));
    }
    save_project(&app, path)
}

/// Adds a folder on another computer. Whether it is there shows when it is opened.
#[tauri::command]
async fn add_ssh_project(app: AppHandle, host: String, folder: String) -> Result<String> {
    save_project(&app, remote::ssh_path(&host, &folder)?)
}

fn save_project(app: &AppHandle, path: String) -> Result<String> {
    update(app, |data| {
        if let Some(existing) = data.projects.iter().find(|p| p.path == path) {
            return Ok(existing.id.clone());
        }
        let name = folder_name(&path);
        // With a single account there is nothing to choose.
        let account_id = match data.accounts.as_slice() {
            [only] => Some(only.id.clone()),
            _ => accounts::for_folder(data, &path).map(|account| account.id.clone()),
        };
        let project = Project {
            id: Uuid::new_v4().to_string(),
            name,
            path,
            account_id,
            last_opened_at: None,
            pinned: false,
            tags: Vec::new(),
            model: None,
            mode: None,
            effort: None,
            remote_control: false,
            compact_at: None,
            agent: None,
            sandbox: false,
            more_folders: Vec::new(),
            args: String::new(),
        };
        let id = project.id.clone();
        data.projects.insert(0, project);
        Ok(id)
    })
}

/// Adds what was dropped on the window. Files are left out.
#[tauri::command]
async fn add_projects(app: AppHandle, paths: Vec<String>) -> Result<usize> {
    let folders: Vec<String> = paths
        .into_iter()
        .filter(|path| Path::new(path).is_dir())
        .collect();
    let count = folders.len();
    // Each one goes to the top, so the first ends up first.
    for path in folders.into_iter().rev() {
        add_project(app.clone(), path).await?;
    }
    Ok(count)
}

fn folder_name(path: &str) -> String {
    if let Some(remote::Place::Ssh { host, folder }) = remote::place(path) {
        // The user's own folder is called after the computer.
        let name = folder.rsplit('/').next().unwrap_or_default();
        return if ["", "~"].contains(&name) {
            host
        } else {
            name.to_owned()
        };
    }
    Path::new(path)
        .file_name()
        .map_or_else(|| path.to_owned(), |n| n.to_string_lossy().into_owned())
}

/// Changes only what the list shows, never the folder. An empty name goes back
/// to the folder's.
#[tauri::command]
async fn edit_project(app: AppHandle, id: String, name: String, pinned: bool) -> Result<()> {
    update(&app, |data| {
        let project = data
            .projects
            .iter_mut()
            .find(|p| p.id == id)
            .ok_or_else(|| Problem::new("project_missing"))?;
        let name: String = name.split_whitespace().collect::<Vec<_>>().join(" ");
        project.name = if name.is_empty() {
            folder_name(&project.path)
        } else {
            name.chars().take(80).collect()
        };
        project.pinned = pinned;
        Ok(())
    })
}

#[tauri::command]
async fn tag_project(app: AppHandle, id: String, tags: Vec<String>) -> Result<()> {
    update(&app, |data| {
        let project = data
            .projects
            .iter_mut()
            .find(|p| p.id == id)
            .ok_or_else(|| Problem::new("project_missing"))?;
        project.tags = accounts::valid_tags(tags);
        Ok(())
    })
}

/// Where the rules of a project or of an account are.
fn rules_folder(app: &AppHandle, id: &str) -> Result<PathBuf> {
    let project = store(app).data().projects.iter().any(|p| p.id == id);
    if !project {
        let account = accounts::find(core(app), id)?;
        return Ok(store(app).account_home(&account.id).join(".gemini"));
    }
    // Rules on another computer aren't read from here.
    let folder = local_folder(app, id)?.ok_or_else(|| Problem::new("project_missing"))?;
    if folder.is_dir() {
        Ok(folder)
    } else {
        Err(Problem::with("folder_missing", folder.display()))
    }
}

#[tauri::command]
async fn read_rules(app: AppHandle, id: String) -> Result<rules::Rules> {
    rules::read(&rules_folder(&app, &id)?)
}

/// `seen` is what the user changed, so nobody else's changes are lost.
#[tauri::command]
async fn write_rules(
    app: AppHandle,
    id: String,
    name: String,
    seen: String,
    text: String,
) -> Result<()> {
    rules::write(&rules_folder(&app, &id)?, &name, &seen, &text)
}

/// What agy may do without asking as this account.
#[tauri::command]
async fn list_permissions(app: AppHandle, id: String) -> Result<Vec<permissions::Rule>> {
    permissions::list(&store(&app).account_home(&accounts::find(core(&app), &id)?.id))
}

#[tauri::command]
async fn add_permission(
    app: AppHandle,
    id: String,
    effect: permissions::Effect,
    rule: String,
) -> Result<()> {
    let home = store(&app).account_home(&accounts::find(core(&app), &id)?.id);
    permissions::add(&home, effect, &rule)
}

#[tauri::command]
async fn remove_permission(
    app: AppHandle,
    id: String,
    effect: permissions::Effect,
    rule: String,
) -> Result<()> {
    let home = store(&app).account_home(&accounts::find(core(&app), &id)?.id);
    permissions::remove(&home, effect, &rule)
}

/// How agy starts in a project.
#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct ProjectStart {
    model: Option<Model>,
    mode: Option<PermissionMode>,
    effort: Option<Effort>,
    remote_control: bool,
    compact_at: Option<u8>,
    agent: Option<String>,
    sandbox: bool,
    more_folders: Vec<String>,
    args: String,
}

/// Adds a first message to choose from, or changes the one with this id.
#[tauri::command]
fn save_message(
    app: AppHandle,
    id: Option<String>,
    name: String,
    text: String,
    project_id: Option<String>,
) -> Result<String> {
    update(&app, |data| {
        messages::save(data, id, &name, &text, project_id)
    })
}

#[tauri::command]
fn remove_message(app: AppHandle, id: String) -> Result<()> {
    update(&app, |data| {
        messages::remove(data, &id);
        Ok(())
    })
}

/// The custom agents of a project and its account.
#[tauri::command]
async fn list_agents(app: AppHandle, id: String) -> Result<Vec<agents::Agent>> {
    let Some(folder) = local_folder(&app, &id)? else {
        return Ok(Vec::new());
    };
    let store = store(&app);
    let account = {
        let data = store.data();
        let project = data.projects.iter().find(|p| p.id == id);
        project.and_then(|p| p.account_id.clone())
    };
    let home = account.map(|id| store.account_home(&id));
    Ok(agents::list(&folder, home.as_deref()))
}

#[tauri::command]
async fn set_project_start(app: AppHandle, id: String, start: ProjectStart) -> Result<()> {
    let ProjectStart {
        model,
        mode,
        effort,
        remote_control,
        compact_at,
        agent,
        sandbox,
        mut more_folders,
        args,
    } = start;
    if let Some(gone) = more_folders.iter().find(|f| !Path::new(f).is_dir()) {
        return Err(Problem::with("more_folder_missing", gone));
    }
    let mut known = std::collections::HashSet::new();
    more_folders.retain(|folder| known.insert(switch::plain(Path::new(folder))));
    let args = args.trim().to_owned();
    launch::arguments(&args)?;
    let model = model.filter(|model| agy::valid_model(&model.id));
    update(&app, |data| {
        let project = data
            .projects
            .iter_mut()
            .find(|p| p.id == id)
            .ok_or_else(|| Problem::new("project_missing"))?;
        if remote::place(&project.path).is_some() && !more_folders.is_empty() {
            // They would be looked for on the other computer.
            return Err(Problem::new("more_folders_remote"));
        }
        // A chosen model has its effort in its name.
        project.effort = effort.filter(|_| model.is_none());
        project.remote_control = remote_control;
        project.compact_at = compact_at;
        project.agent = agent.filter(|agent| !agent.is_empty());
        project.sandbox = sandbox;
        project.more_folders = more_folders;
        (project.model, project.mode, project.args) = (model, mode, args);
        Ok(())
    })
}

#[tauri::command]
async fn list_models(app: AppHandle, account_id: String) -> Result<Vec<Model>> {
    let home = store(&app).account_home(&accounts::find(core(&app), &account_id)?.id);
    agy::models(core(&app), &home).await
}

/// Points the project at a folder that was moved. Everything else stays.
#[tauri::command]
async fn relocate_project(app: AppHandle, id: String, path: String) -> Result<()> {
    if !Path::new(&path).is_dir() {
        return Err(Problem::with("folder_missing", &path));
    }
    update(&app, |data| {
        if let Some(other) = data.projects.iter().find(|p| p.path == path && p.id != id) {
            return Err(Problem::with("folder_taken", &other.name));
        }
        let project = data
            .projects
            .iter_mut()
            .find(|p| p.id == id)
            .ok_or_else(|| Problem::new("project_missing"))?;
        // A name the user chose is kept, one that came from the folder isn't.
        if project.name == folder_name(&project.path) {
            project.name = folder_name(&path);
        }
        project.path = path;
        Ok(())
    })?;
    store(&app).look_for_folders();
    Ok(())
}

/// Puts a project in the place of another one.
#[tauri::command]
async fn move_project(app: AppHandle, id: String, target: String) -> Result<()> {
    update(&app, |data| {
        let place = |id: &str| {
            data.projects
                .iter()
                .position(|p| p.id == id)
                .ok_or_else(|| Problem::new("project_missing"))
        };
        let (from, to) = (place(&id)?, place(&target)?);
        let project = data.projects.remove(from);
        data.projects.insert(to, project);
        Ok(())
    })
}

#[tauri::command]
async fn assign_project(app: AppHandle, id: String, account_id: String) -> Result<()> {
    accounts::find(core(&app), &account_id)?;
    update(&app, |data| {
        let project = data
            .projects
            .iter_mut()
            .find(|p| p.id == id)
            .ok_or_else(|| Problem::new("project_missing"))?;
        project.account_id = Some(account_id);
        Ok(())
    })
}

/// Uses the account for the folder, which becomes a project if it isn't one yet.
async fn use_account(app: &AppHandle, folder: String, account_id: String) -> Result<()> {
    accounts::usable(core(app), &account_id)?;
    let id = add_project(app.clone(), folder).await?;
    assign_project(app.clone(), id, account_id).await
}

#[tauri::command]
async fn remove_project(app: AppHandle, id: String) -> Result<RemovedProject> {
    update(&app, |data| {
        let index = data
            .projects
            .iter()
            .position(|p| p.id == id)
            .ok_or_else(|| Problem::new("project_missing"))?;
        let project = data.projects.remove(index);
        Ok(RemovedProject { index, project })
    })
}

/// Undoes `remove_project`.
#[tauri::command]
async fn restore_project(app: AppHandle, removed: RemovedProject) -> Result<()> {
    update(&app, |data| {
        let RemovedProject { index, mut project } = removed;
        // The folder may have been added again in the meantime.
        if data.projects.iter().any(|p| p.path == project.path) {
            return Ok(());
        }
        if !data
            .accounts
            .iter()
            .any(|a| Some(&a.id) == project.account_id.as_ref())
        {
            project.account_id = None;
        }
        data.projects
            .insert(index.min(data.projects.len()), project);
        Ok(())
    })
}

#[tauri::command]
async fn open_project(
    app: AppHandle,
    id: String,
    account_id: Option<String>,
    message: Option<String>,
) -> Result<bool> {
    let message = message.as_deref();
    match account_id {
        // Only this time: the project keeps its account.
        Some(account) => {
            let start = message.map_or(launch::Start::New, launch::Start::Message);
            launch::open_as(core(&app), &id, start, Some(&account), None).await
        }
        None => switch::open_project(core(&app), &id, message).await,
    }
}

/// Opens the project at its last conversation.
#[tauri::command]
async fn resume_project(app: AppHandle, id: String) -> Result<bool> {
    switch::resume(core(&app), &id).await
}

/// Looks through the conversations of all accounts. Each place in the interface that searches
/// has a name of its own: a new search ends the one before from the same place, because
/// nobody waits for that any more.
#[tauri::command]
async fn search_conversations(
    app: AppHandle,
    text: String,
    place: String,
) -> Result<Vec<search::Found>> {
    static LATEST: LazyLock<Mutex<HashMap<String, u64>>> = LazyLock::new(Mutex::default);
    let mine = {
        let mut latest = LATEST.lock().unwrap();
        let count = latest.entry(place.clone()).or_default();
        *count += 1;
        *count
    };
    let accounts: Vec<_> = {
        let store = store(&app);
        let accounts = store.data().accounts.clone();
        accounts
            .into_iter()
            .map(|account| (store.account_home(&account.id), account))
            .map(|(home, account)| (account, home))
            .collect()
    };
    tauri::async_runtime::spawn_blocking(move || {
        let over = || LATEST.lock().unwrap().get(&place) != Some(&mine);
        search::search(&accounts, &text, &over)
    })
    .await
    .map_err(|e| Problem::with("unknown", e))
}

/// The accounts with their folders.
fn homes(app: &AppHandle) -> Vec<(String, PathBuf)> {
    let store = store(app);
    let ids: Vec<String> = store.data().accounts.iter().map(|a| a.id.clone()).collect();
    ids.into_iter()
        .map(|id| (id.clone(), store.account_home(&id)))
        .collect()
}

/// The conversations of all accounts.
#[tauri::command]
async fn list_talks(app: AppHandle) -> Result<Vec<talks::Talk>> {
    let accounts = homes(&app);
    let apps = store(&app).running.lock().unwrap().clone();
    tauri::async_runtime::spawn_blocking(move || talks::list(&accounts, &apps))
        .await
        .map_err(|e| Problem::with("unknown", e))
}

#[tauri::command]
fn pin_talk(app: AppHandle, id: String, pinned: bool) -> Result<()> {
    update(&app, |data| talks::pin(&mut data.pinned_talks, &id, pinned))
}

#[tauri::command]
fn tag_talk(app: AppHandle, id: String, tags: Vec<String>) -> Result<()> {
    update(&app, |data| talks::tag(&mut data.talk_tags, &id, tags))
}

/// Takes conversations out of the list until they go on, or lists them again.
#[tauri::command]
fn put_away(app: AppHandle, talks: Vec<talks::Away>, away: bool) -> Result<()> {
    update(&app, |data| talks::put_away(&mut data.away, talks, away))
}

async fn talk(
    app: &AppHandle,
    account_id: &str,
    place: talks::Place,
    id: String,
) -> Result<talks::Content> {
    let home = store(app).account_home(&accounts::find(core(app), account_id)?.id);
    let prices = antigravity_agent_core::prices::table(&store(app).root);
    tauri::async_runtime::spawn_blocking(move || talks::content(&home, place, &id, &prices))
        .await
        .map_err(|e| Problem::with("unknown", e))?
        .ok_or_else(|| Problem::new("conversation_gone"))
}

/// What is in one of them.
#[tauri::command]
async fn read_talk(
    app: AppHandle,
    account_id: String,
    place: talks::Place,
    id: String,
) -> Result<talks::Content> {
    talk(&app, &account_id, place, id).await
}

/// Writes one of them as Markdown to the place the user picked.
#[tauri::command]
async fn export_talk(
    app: AppHandle,
    account_id: String,
    place: talks::Place,
    id: String,
    title: String,
    path: String,
) -> Result<()> {
    let path = Path::new(&path);
    if path
        .extension()
        .is_none_or(|e| !e.eq_ignore_ascii_case("md"))
    {
        return Err(Problem::new("table_failed"));
    }
    let content = talk(&app, &account_id, place, id).await?;
    let user = lang::text(core(&app), "export.user", &[]);
    let agent = lang::text(core(&app), "export.agent", &[]);
    std::fs::write(path, talks::markdown(&title, &content, &user, &agent))
        .map_err(|e| Problem::with("table_failed", e))
}

/// The last commits of a project. None without a repository, or on another system.
#[tauri::command]
async fn list_commits(app: AppHandle, id: String) -> Result<Option<Vec<commits::Commit>>> {
    Ok(match local_folder(&app, &id)? {
        Some(folder) => commits::list(&folder).await,
        None => None,
    })
}

/// What a commit of the project changed, or what isn't committed yet.
#[tauri::command]
async fn list_changes(
    app: AppHandle,
    id: String,
    commit: Option<String>,
) -> Result<Option<commits::Changes>> {
    Ok(match (local_folder(&app, &id)?, commit) {
        (Some(folder), Some(commit)) => commits::of_commit(&folder, &commit).await,
        (Some(folder), None) => commits::open(&folder).await,
        (None, _) => None,
    })
}

/// The copies of a project. None without a repository.
#[tauri::command]
async fn list_copies(app: AppHandle, id: String) -> Result<Option<Vec<copies::Copy>>> {
    let Some(folder) = local_folder(&app, &id)? else {
        return Ok(None);
    };
    match copies::list(&folder).await {
        Err(problem) if problem.code == "copy_no_repository" => Ok(None),
        copies => copies.map(Some),
    }
}

fn repository(app: &AppHandle, id: &str) -> Result<PathBuf> {
    local_folder(app, id)?.ok_or_else(|| Problem::new("copy_no_repository"))
}

#[tauri::command]
async fn make_copy(app: AppHandle, id: String, name: String) -> Result<copies::Made> {
    copies::make(&repository(&app, &id)?, &name).await
}

/// Makes a copy of a branch from `list_branches`.
#[tauri::command]
async fn make_copy_of(app: AppHandle, id: String, branch: String) -> Result<copies::Made> {
    copies::make_of(&repository(&app, &id)?, &branch).await
}

#[tauri::command]
async fn list_branches(app: AppHandle, id: String) -> Result<copies::Branches> {
    copies::branches(&repository(&app, &id)?).await
}

#[tauri::command]
async fn open_copy(
    app: AppHandle,
    id: String,
    path: String,
    message: Option<String>,
) -> Result<bool> {
    let copy = copies::find(&repository(&app, &id)?, &path).await?;
    let start = message
        .as_deref()
        .map_or(launch::Start::New, launch::Start::Message);
    launch::open_as(core(&app), &id, start, None, Some(Path::new(&copy.path))).await
}

/// Everything that is different in a copy since it was made.
#[tauri::command]
async fn copy_changes(
    app: AppHandle,
    id: String,
    path: String,
) -> Result<Option<commits::Changes>> {
    let folder = repository(&app, &id)?;
    let copy = copies::find(&folder, &path).await?;
    Ok(commits::of_copy(Path::new(&copy.path), &folder).await)
}

#[tauri::command]
async fn show_copy(app: AppHandle, id: String, path: String) -> Result<()> {
    let copy = copies::find(&repository(&app, &id)?, &path).await?;
    app.opener()
        .open_path(copy.path, None::<&str>)
        .map_err(|e| Problem::with("folder_failed", e))
}

/// How much space a copy takes.
#[tauri::command]
async fn copy_size(app: AppHandle, id: String, path: String) -> Result<u64> {
    copies::size(&repository(&app, &id)?, &path).await
}

/// Opens a terminal in the folder of the project, or in that of a copy.
#[tauri::command]
async fn open_shell(app: AppHandle, id: String, copy: Option<String>) -> Result<()> {
    let copy = match copy {
        Some(path) => Some(copies::find(&repository(&app, &id)?, &path).await?.path),
        None => None,
    };
    launch::open_shell(core(&app), &id, copy.as_deref().map(Path::new))
}

/// Without `force` only when no work would be lost.
#[tauri::command]
async fn remove_copy(app: AppHandle, id: String, path: String, force: bool) -> Result<()> {
    let folder = repository(&app, &id)?;
    let wanted = switch::plain(Path::new(&path));
    let busy = store(&app).tasks.lock().unwrap().iter().any(|task| {
        task.state != talks::State::Idle
            && task
                .folder
                .as_deref()
                .is_some_and(|folder| switch::plain(Path::new(folder)) == wanted)
    });
    if busy {
        return Err(Problem::new("copy_busy"));
    }
    copies::remove(&folder, &path, force).await
}

/// The project's folder, unless it is on another computer.
fn local_folder(app: &AppHandle, id: &str) -> Result<Option<PathBuf>> {
    let path = store(app)
        .data()
        .projects
        .iter()
        .find(|p| p.id == id)
        .map(|p| p.path.clone())
        .ok_or_else(|| Problem::new("project_missing"))?;
    Ok(remote::place(&path).is_none().then(|| PathBuf::from(path)))
}

/// What an account needs, and whether it has it.
#[tauri::command]
async fn check_account(app: AppHandle, id: String) -> Result<Vec<health::Check>> {
    health::look(core(&app), &id).await
}

/// The tokens all accounts used, as far as their transcripts go back.
/// What the models cost, as far as it is known now.
#[tauri::command]
async fn list_prices(app: AppHandle) -> antigravity_agent_core::prices::Table {
    antigravity_agent_core::prices::table(&store(&app).root)
}

#[tauri::command]
async fn token_usage(app: AppHandle) -> Result<Vec<usage::Used>> {
    let accounts = homes(&app);
    let root = store(&app).root.clone();
    let everywhere = {
        let store = store(&app);
        let wanted = store.data().settings.usage_everywhere;
        wanted.then(|| store.real_home.clone())
    };
    tauri::async_runtime::spawn_blocking(move || match everywhere {
        Some(real_home) => usage::usage_everywhere(&root, &accounts, &real_home),
        None => usage::usage(&root, &accounts),
    })
    .await
    .map_err(|e| Problem::with("unknown", e))
}

/// What the quota checks of the last 30 days said.
#[tauri::command]
fn quota_history(app: AppHandle, account_id: String) -> Result<Vec<history::Point>> {
    let id = accounts::find(core(&app), &account_id)?.id;
    let home = store(&app).account_home(&id);
    Ok(history::read(&home))
}

/// The project whose copy a conversation in the terminal began in, and the branch it had.
fn copy_of_talk(
    app: &AppHandle,
    account_id: &str,
    id: &str,
    folder: &Path,
) -> Result<(PathBuf, Option<String>)> {
    let project = copies::project(&store(app).data().projects, folder)
        .map(|(project, _)| PathBuf::from(&project.path))
        .ok_or_else(|| Problem::new("copy_gone"))?;
    if uuid::Uuid::parse_str(id).is_err() {
        return Err(Problem::new("conversation_gone"));
    }
    let home = store(app).account_home(&accounts::find(core(app), account_id)?.id);
    Ok((project, talks::began_on(&home.join(switch::DATA), id)))
}

/// Whether the folder in which a conversation of the terminal began is gone. agy runs its
/// commands only there.
#[tauri::command]
async fn lost_folder(
    app: AppHandle,
    account_id: String,
    id: String,
    folder: String,
) -> Result<Option<copies::Lost>> {
    // Looking there would start the other system.
    if remote::place(&folder).is_some() {
        return Ok(None);
    }
    let folder = PathBuf::from(folder);
    // A disk that is away can take a while to answer.
    let looked = folder.clone();
    let there = tauri::async_runtime::spawn_blocking(move || looked.is_dir())
        .await
        .map_err(|e| Problem::with("unknown", e))?;
    if there {
        return Ok(None);
    }
    let again = match copy_of_talk(&app, &account_id, &id, &folder) {
        Ok((project, branch)) => copies::again(&project, &folder, branch.as_deref()).await,
        Err(_) => None,
    };
    Ok(Some(copies::Lost { again }))
}

/// Makes the copy again in which a conversation began.
#[tauri::command]
async fn make_copy_again(
    app: AppHandle,
    account_id: String,
    id: String,
    folder: String,
) -> Result<copies::Made> {
    let folder = Path::new(&folder);
    let (project, branch) = copy_of_talk(&app, &account_id, &id, folder)?;
    copies::make_again(&project, folder, branch.as_deref()).await
}

/// Goes on with a conversation that was found. Its folder becomes a project, if it
/// isn't one already.
#[tauri::command]
async fn resume_found(
    app: AppHandle,
    account_id: String,
    conversation_id: String,
    folder: String,
) -> Result<bool> {
    switch::can_resume(core(&app), &account_id, &conversation_id).await?;
    let start = launch::Start::Conversation(&conversation_id);
    let complete = open_folder_as(&app, &account_id, folder, start).await?;
    let which = again::Which {
        account_id,
        id: conversation_id,
    };
    again::opened(store(&app), which);
    publish(&app);
    Ok(complete)
}

/// Opens a new terminal where a conversation of the desktop app took place. Only agy itself
/// can bring the conversation there, and only the user can tell it to.
#[tauri::command]
async fn open_for_import(app: AppHandle, account_id: String, folder: String) -> Result<bool> {
    accounts::usable(core(&app), &account_id)?;
    open_folder_as(&app, &account_id, folder, launch::Start::New).await
}

/// Opens a folder with this account. It becomes a project, if it isn't one already.
async fn open_folder_as(
    app: &AppHandle,
    account_id: &str,
    folder: String,
    start: launch::Start<'_>,
) -> Result<bool> {
    let at = PathBuf::from(&folder);
    let known = copies::project(&store(app).data().projects, &at).map(|(p, _)| {
        (
            p.id.clone(),
            switch::plain(Path::new(&p.path)) != switch::plain(&at),
        )
    });
    let (project, copied) = match known {
        Some(known) => known,
        None => {
            let id = add_project(app.clone(), folder).await?;
            assign_project(app.clone(), id.clone(), account_id.to_owned()).await?;
            (id, false)
        }
    };
    let copy = copied.then_some(at.as_path());
    launch::open_as(core(app), &project, start, Some(account_id), copy).await
}

/// Doesn't offer the conversations from before the restart any more.
#[tauri::command]
fn dismiss_again(app: AppHandle) {
    again::dismiss(store(&app));
    publish(&app);
}

/// Brings the terminal of a task to the front.
#[tauri::command]
async fn show_terminal(app: AppHandle, account_id: String, id: String) -> Result<()> {
    if tasks::show(core(&app), &account_id, &id).await {
        Ok(())
    } else {
        Err(Problem::new("terminal_gone"))
    }
}

/// Starts agy's web page for the project.
#[tauri::command]
async fn open_in_browser(app: AppHandle, id: String) -> Result<bool> {
    launch::open_project_at(core(&app), &id, launch::Start::Browser).await
}

/// Moves the project to the suggested account and opens it there.
#[tauri::command]
async fn switch_project(app: AppHandle, id: String) -> Result<()> {
    switch::switch(core(&app), &id, false).await.map(drop)
}

#[tauri::command]
async fn open_app(app: AppHandle, account_id: String) -> Result<()> {
    desktop::open(core(&app), &account_id)
}

/// Shows the project's or the account's folder in the system's file manager.
#[tauri::command]
async fn open_folder(app: AppHandle, id: String) -> Result<()> {
    let folder = {
        let store = store(&app);
        let project = store.data().projects.iter().find(|p| p.id == id).cloned();
        match project {
            Some(project) => PathBuf::from(project.path),
            None => store.account_home(&accounts::find(core(&app), &id)?.id),
        }
    };
    if !folder.is_dir() {
        return Err(Problem::with("folder_missing", folder.display()));
    }
    app.opener()
        .open_path(folder.to_string_lossy(), None::<&str>)
        .map_err(|e| Problem::with("folder_failed", e))
}

/// Opens a file that the conversation changed in an editor, or shows where it is. The
/// window only names it, so nothing else can be opened this way.
#[tauri::command]
async fn open_changed_file(
    app: AppHandle,
    account_id: String,
    place: talks::Place,
    id: String,
    path: String,
    editor: Option<String>,
) -> Result<()> {
    let account = accounts::find(core(&app), &account_id)?;
    let home = store(&app).account_home(&account.id);
    let prices = antigravity_agent_core::prices::table(&store(&app).root);
    let known = talks::content(&home, place, &id, &prices)
        .is_some_and(|content| content.files.iter().any(|(file, _)| *file == path));
    if !known {
        return Err(Problem::with("file_missing", &path));
    }
    let folder = talks::folders(&home.join(place.data()))
        .unwrap_or_default()
        .into_iter()
        .find_map(|(talk, folder)| (talk == id).then(|| PathBuf::from(folder)));
    let mut file = PathBuf::from(&path);
    if let (true, Some(folder)) = (file.is_relative(), &folder) {
        file = folder.join(file);
    }
    if !file.is_file() {
        return Err(Problem::with("file_missing", &path));
    }
    match editor {
        Some(editor) => {
            editors::open_file(&store(&app).real_home, &editor, folder.as_deref(), &file)
        }
        None => app
            .opener()
            .reveal_item_in_dir(&file)
            .map_err(|e| Problem::with("folder_failed", e)),
    }
}

/// The page's own clipboard waits forever while the window is in the background.
/// Runs on the main thread, because on Linux the text is gone with its owner.
#[tauri::command]
fn copy_text(app: AppHandle, text: String) -> Result<()> {
    copy(&app, |clipboard| clipboard.set_text(text))
}

/// Gets the points of the picture, four bytes for each, and how wide it is as a header.
#[tauri::command]
fn copy_picture(app: AppHandle, request: tauri::ipc::Request<'_>) -> Result<()> {
    let wrong = || Problem::new("copy_failed");
    let tauri::ipc::InvokeBody::Raw(points) = request.body() else {
        return Err(wrong());
    };
    let width = request.headers().get("width");
    let width: usize = width
        .and_then(|width| width.to_str().ok()?.parse().ok())
        .filter(|width| *width > 0 && !points.is_empty() && points.len() % (width * 4) == 0)
        .ok_or_else(wrong)?;
    let picture = arboard::ImageData {
        width,
        height: points.len() / (width * 4),
        bytes: points.into(),
    };
    copy(&app, |clipboard| clipboard.set_image(picture))
}

fn copy(
    app: &AppHandle,
    set: impl FnOnce(&mut arboard::Clipboard) -> std::result::Result<(), arboard::Error>,
) -> Result<()> {
    let shell = shell(app);
    let mut clipboard = shell.clipboard.lock().unwrap();
    if clipboard.is_none() {
        *clipboard = Some(arboard::Clipboard::new().map_err(|e| Problem::with("copy_failed", e))?);
    }
    match clipboard.as_mut() {
        Some(clipboard) => set(clipboard).map_err(|e| Problem::with("copy_failed", e)),
        None => Ok(()),
    }
}

#[tauri::command]
async fn list_editors(app: AppHandle) -> Vec<editors::Editor> {
    editors::installed(&store(&app).real_home)
}

#[tauri::command]
async fn open_in_editor(app: AppHandle, id: String, editor: String) -> Result<()> {
    let project = store(&app)
        .data()
        .projects
        .iter()
        .find(|p| p.id == id)
        .cloned()
        .ok_or_else(|| Problem::new("project_missing"))?;
    editors::open(&store(&app).real_home, &editor, Path::new(&project.path))
}

#[tauri::command]
async fn create_shortcut(app: AppHandle, account_id: String) -> Result<()> {
    shortcut::create(&app, &account_id)
}

#[tauri::command]
async fn open_app_logs(app: AppHandle, account_id: String) -> Result<()> {
    accounts::find(core(&app), &account_id)?;
    let logs = desktop::logs(&store(&app).account_home(&account_id))
        .ok_or_else(|| Problem::new("no_logs"))?;
    app.opener()
        .open_path(logs.to_string_lossy(), None::<&str>)
        .map_err(|e| Problem::with("folder_failed", e))
}

#[tauri::command]
async fn close_app(app: AppHandle, account_id: String) -> Result<()> {
    desktop::close(core(&app), &account_id).await
}

#[tauri::command]
async fn save_settings(app: AppHandle, mut settings: Settings) -> Result<()> {
    switch::check(core(&app), &mut settings.switch_accounts);
    settings.zoom = settings.zoom.clamp(window::ZOOM.0, window::ZOOM.1);
    settings.credits_alert_threshold = settings.credits_alert_threshold.clamp(1, 1_000_000);
    let (path_changed, hotkey) = {
        let store = store(&app);
        let old = &store.data().settings;
        (old.agy_path != settings.agy_path, old.hotkey.clone())
    };
    if hotkey != settings.hotkey {
        if let Err(problem) = hotkey::set(&app, settings.hotkey.as_deref()) {
            // The one before keeps working.
            let _ = hotkey::set(&app, hotkey.as_deref());
            return Err(problem);
        }
    }
    update(&app, |data| {
        let changed = data.settings.alert_levels != settings.alert_levels;
        let credits_changed =
            data.settings.credits_alert_threshold != settings.credits_alert_threshold;
        data.settings = settings;
        if changed {
            let (levels, hidden) = (data.settings.levels(), data.settings.hidden_models.clone());
            for account in &mut data.accounts {
                if let Some(quota) = &account.quota {
                    // The user has just seen what is left, so nothing of it is news.
                    alerts::update(&mut account.alerts, &quota.without(&hidden), levels, None);
                }
            }
        }
        if credits_changed {
            let threshold = data.settings.credits_alert_threshold;
            for account in &mut data.accounts {
                account.credits_alerted = false;
                alerts::update_credits(
                    &mut account.credits_alerted,
                    account.credits_state,
                    threshold,
                );
            }
        }
        Ok(())
    })?;
    window::apply_appearance(&app);
    window::follow_mini(&app);
    if path_changed {
        agy::detect(core(&app)).await;
        publish(&app);
    }
    Ok(())
}

#[tauri::command]
fn show_window(app: AppHandle) {
    window::show(&app);
}

#[tauri::command]
fn fit_mini(app: AppHandle, height: f64) {
    window::fit_mini(&app, height);
}

#[tauri::command]
fn fit_panel(app: AppHandle, height: f64) {
    window::fit_panel(&app, height);
}

#[tauri::command]
fn close_panel(app: AppHandle) {
    window::close_panel(&app);
}

/// Asks the system, because the user can also change this in its settings.
#[tauri::command]
async fn starts_at_login(app: AppHandle) -> bool {
    app.autolaunch().is_enabled().unwrap_or(false)
}

#[tauri::command]
async fn start_at_login(app: AppHandle, on: bool) -> Result<()> {
    let launch = app.autolaunch();
    // Turning it off when it is off already is an error on some systems.
    if launch.is_enabled().unwrap_or(false) == on {
        return Ok(());
    }
    if on {
        launch.enable()
    } else {
        launch.disable()
    }
    .map_err(|e| Problem::with("login_item_failed", e))
}

/// The user has seen what went wrong outside of the window.
#[tauri::command]
async fn explained(app: AppHandle) {
    store(&app).unexplained.lock().unwrap().take();
    publish(&app);
}

/// Where the notification that was clicked leads, once.
#[tauri::command]
async fn take_goal(app: AppHandle) -> Option<Goal> {
    shell(&app).goal.lock().unwrap().take()
}

/// The window isn't taken down while something in it is half done.
#[tauri::command]
fn keep_window(app: AppHandle, keep: bool) {
    shell(&app).keep_window.store(keep, Ordering::SeqCst);
}

#[derive(serde::Serialize)]
struct Extras {
    skills: Vec<share::Extra>,
    plugins: Vec<share::Extra>,
    servers: Vec<share::Extra>,
}

/// What the account's agy and app can use.
#[tauri::command]
async fn list_extras(app: AppHandle, id: String) -> Result<Extras> {
    let account = accounts::find(core(&app), &id)?;
    let home = store(&app).account_home(&id);
    Ok(Extras {
        skills: share::account_skills(&home)?,
        plugins: agy::plugins(core(&app), &home).await?,
        servers: share::account_servers(&home, &account.shared_mcp)?,
    })
}

#[tauri::command]
async fn turn_extra(
    app: AppHandle,
    id: String,
    kind: String,
    name: String,
    on: bool,
) -> Result<()> {
    let extras = list_extras(app.clone(), id.clone()).await?;
    let known = match kind.as_str() {
        "plugin" => extras.plugins,
        "mcp" => extras.servers,
        _ => Vec::new(),
    };
    // Becomes part of a command, so only names that are really there are used.
    if name.starts_with('-') || !known.iter().any(|extra| extra.name == name) {
        return Err(Problem::new("extra_missing"));
    }
    let home = store(&app).account_home(&id);
    agy::turn(core(&app), &home, &kind, &name, on).await
}

#[tauri::command]
async fn add_mcp_server(app: AppHandle, id: String, server: share::NewServer) -> Result<()> {
    let account = accounts::find(core(&app), &id)?;
    share::add_server(&store(&app).account_home(&account.id), &server)
}

/// The account's own server, without its keys. A shared one is changed where it is from.
fn own_server(app: &AppHandle, id: &str, name: &str) -> Result<PathBuf> {
    let account = accounts::find(core(app), id)?;
    if account.shared_mcp.iter().any(|shared| shared == name) {
        return Err(Problem::new("extra_missing"));
    }
    Ok(store(app).account_home(&account.id))
}

#[tauri::command]
async fn known_mcp_server(app: AppHandle, id: String, name: String) -> Result<share::Known> {
    share::known_server(&own_server(&app, &id, &name)?, &name)
}

#[tauri::command]
async fn change_mcp_server(app: AppHandle, id: String, server: share::NewServer) -> Result<()> {
    share::change_server(&own_server(&app, &id, &server.name)?, &server)
}

#[tauri::command]
async fn install_plugin(app: AppHandle, id: String, source: String) -> Result<Vec<String>> {
    let account = accounts::find(core(&app), &id)?;
    let home = store(&app).account_home(&account.id);
    plugins::install(core(&app), &home, &source).await
}

/// What a plugin runs by itself.
#[tauri::command]
async fn plugin_commands(app: AppHandle, id: String, name: String) -> Result<plugins::Commands> {
    let home = store(&app).account_home(&accounts::find(core(&app), &id)?.id);
    plugins::of(core(&app), &home, &name).await
}

/// Only the account's own. A shared one belongs to the user's own Antigravity.
#[tauri::command]
async fn remove_plugin(app: AppHandle, id: String, name: String) -> Result<()> {
    let account = accounts::find(core(&app), &id)?;
    let home = store(&app).account_home(&account.id);
    let own = agy::plugins(core(&app), &home).await?;
    // Becomes part of a command, so only names that are really there are used.
    if name.starts_with('-') || !own.iter().any(|p| p.name == name && !p.shared) {
        return Err(Problem::new("extra_missing"));
    }
    agy::remove_plugin(core(&app), &home, &name).await
}

/// Only the account's own. A shared one is turned off in the options.
#[tauri::command]
async fn remove_mcp_server(app: AppHandle, id: String, name: String) -> Result<()> {
    let account = accounts::find(core(&app), &id)?;
    if account.shared_mcp.contains(&name) {
        return Err(Problem::new("extra_missing"));
    }
    share::remove_server(&store(&app).account_home(&account.id), &name)
}

#[tauri::command]
async fn list_conversations(app: AppHandle, id: String) -> Result<Vec<agy::Conversation>> {
    let home = store(&app).account_home(&accounts::find(core(&app), &id)?.id);
    agy::conversations(core(&app), &home).await
}

/// Deletes the chosen conversations, except those that were opened meanwhile.
#[tauri::command]
async fn delete_conversations(app: AppHandle, id: String, ids: Vec<String>) -> Result<()> {
    let home = store(&app).account_home(&accounts::find(core(&app), &id)?.id);
    let ids = closed(&app, &home, &ids).await?;
    agy::delete_conversations(core(&app), &home, &ids).await?;
    publish(&app);
    Ok(())
}

/// What is left of conversations that agy deleted earlier.
#[tauri::command]
async fn count_leftovers(app: AppHandle, id: String) -> Result<leftovers::Leftovers> {
    let home = store(&app).account_home(&accounts::find(core(&app), &id)?.id);
    tauri::async_runtime::spawn_blocking(move || leftovers::count(&home))
        .await
        .map_err(|e| Problem::with("unknown", e))
}

#[tauri::command]
async fn delete_leftovers(app: AppHandle, id: String) -> Result<()> {
    let home = store(&app).account_home(&accounts::find(core(&app), &id)?.id);
    tauri::async_runtime::spawn_blocking(move || leftovers::remove_earlier(&home))
        .await
        .map_err(|e| Problem::with("unknown", e))?
}

/// Those of the conversations that nobody has open now.
async fn closed(app: &AppHandle, home: &Path, ids: &[String]) -> Result<Vec<String>> {
    Ok(agy::conversations(core(app), home)
        .await?
        .into_iter()
        .filter(|c| !c.open && ids.contains(&c.id))
        .map(|c| c.id)
        .collect())
}

#[tauri::command]
async fn shrink_conversations(app: AppHandle, id: String, ids: Vec<String>) -> Result<agy::Shrunk> {
    let home = store(&app).account_home(&accounts::find(core(&app), &id)?.id);
    let ids = closed(&app, &home, &ids).await?;
    agy::shrink(core(&app), &home, &ids).await
}

/// Puts one back as it was before it was shrunk.
#[tauri::command]
async fn unshrink_conversation(app: AppHandle, id: String, conversation: String) -> Result<()> {
    let home = store(&app).account_home(&accounts::find(core(&app), &id)?.id);
    let known = closed(&app, &home, std::slice::from_ref(&conversation)).await?;
    let known = known
        .first()
        .ok_or_else(|| Problem::new("conversation_open"))?;
    agy::unshrink(core(&app), &home, known).await
}

#[tauri::command]
async fn delete_originals(app: AppHandle, id: String) -> Result<()> {
    let home = store(&app).account_home(&accounts::find(core(&app), &id)?.id);
    agy::delete_originals(core(&app), &home).await
}

#[tauri::command]
async fn report(app: AppHandle) -> String {
    report::text(core(&app))
}

#[tauri::command]
async fn detect_agy(app: AppHandle) {
    agy::detect(core(&app)).await;
    publish(&app);
}

#[tauri::command]
async fn install_agy(app: AppHandle) -> Result<()> {
    agy::install(core(&app)).await
}

/// Writes a table to the place the user picked.
#[tauri::command]
async fn save_table(path: String, text: String) -> Result<()> {
    let path = Path::new(&path);
    if path
        .extension()
        .is_none_or(|e| !e.eq_ignore_ascii_case("csv"))
    {
        return Err(Problem::new("table_failed"));
    }
    // Without the mark at the start Excel doesn't read it as UTF-8.
    std::fs::write(path, format!("\u{feff}{text}")).map_err(|e| Problem::with("table_failed", e))
}

#[tauri::command]
async fn save_picture(path: String, png: Vec<u8>) -> Result<()> {
    let path = Path::new(&path);
    let named = path
        .extension()
        .is_some_and(|e| e.eq_ignore_ascii_case("png"));
    if !named || !png.starts_with(b"\x89PNG\r\n\x1a\n") {
        return Err(Problem::new("table_failed"));
    }
    std::fs::write(path, png).map_err(|e| Problem::with("table_failed", e))
}

#[tauri::command]
async fn save_backup(app: AppHandle, path: String) -> Result<()> {
    backup::save(core(&app), Path::new(&path))
}

#[tauri::command]
async fn restore_backup(app: AppHandle, path: String) -> Result<backup::Restored> {
    let restored = backup::restore(core(&app), Path::new(&path))?;
    window::apply_appearance(&app);
    window::follow_mini(&app);
    Ok(restored)
}

#[tauri::command]
async fn check_update(
    webview: tauri::Webview,
) -> tauri_plugin_updater::Result<Option<serde_json::Value>> {
    use tauri_plugin_updater::UpdaterExt;

    // Bound the whole check, but only the wait for the next data during a download.
    const WAIT: Duration = Duration::from_secs(30);
    let updater = webview
        .updater_builder()
        .configure_client(|client| client.read_timeout(WAIT))
        .build()?;
    let found = tokio::time::timeout(WAIT, updater.check())
        .await
        .map_err(std::io::Error::from)??;
    Ok(found.map(|update| {
        // Give the plugin's JS Update the same resource its own check would register.
        let mut metadata = serde_json::json!({
            "currentVersion": update.current_version,
            "version": update.version,
            "rawJson": update.raw_json,
        });
        metadata["rid"] = webview.resources_table().add(update).into();
        metadata
    }))
}

#[tauri::command]
async fn open_release_notes(app: AppHandle, version: String) -> Result<()> {
    let version = version.trim_start_matches('v');
    // Comes from the network and becomes part of a link.
    if !version
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || ".-+".contains(c))
    {
        return Err(Problem::new("browser_failed"));
    }
    app.opener()
        .open_url(format!("{RELEASES}/tag/v{version}"), None::<&str>)
        .map_err(|_| Problem::new("browser_failed"))
}

#[tauri::command]
async fn open_data_folder(app: AppHandle) -> Result<()> {
    app.opener()
        .open_path(store(&app).root.to_string_lossy(), None::<&str>)
        .map_err(|e| Problem::with("folder_failed", e))
}

#[tauri::command]
async fn dismiss_recovery(app: AppHandle) {
    store(&app).recovery.lock().unwrap().take();
    publish(&app);
}

/// Google's page for the account's problem. None when the problem turned out to be solved.
async fn help_link(app: &AppHandle, account_id: Option<&str>) -> Result<Option<String>> {
    let link = accounts::help_link(core(app), account_id).await?;
    let solved = match account_id {
        Some(id) if link.is_none() => accounts::find(core(app), id)?.problem.is_none(),
        _ => false,
    };
    if link.is_none() && !solved {
        return Err(Problem::new("no_link"));
    }
    Ok(link)
}

#[tauri::command]
async fn open_help_link(app: AppHandle, account_id: Option<String>) -> Result<()> {
    let Some(link) = help_link(&app, account_id.as_deref()).await? else {
        return Ok(());
    };
    app.opener()
        .open_url(link, None::<&str>)
        .map_err(|_| Problem::new("browser_failed"))
}

/// For a browser in which another account is signed in. Tells whether there was a link to
/// copy. It never reaches the page of the window.
#[tauri::command]
async fn copy_help_link(app: AppHandle, account_id: Option<String>) -> Result<bool> {
    let Some(link) = help_link(&app, account_id.as_deref()).await? else {
        return Ok(false);
    };
    let (done, copied) = tokio::sync::oneshot::channel();
    let handle = app.clone();
    app.run_on_main_thread(move || {
        let _ = done.send(copy(&handle, |clipboard| private(clipboard).text(link)));
    })
    .map_err(|e| Problem::with("copy_failed", e))?;
    copied
        .await
        .map_err(|e| Problem::with("copy_failed", e))?
        .map(|()| true)
}

/// Asks the system, and programs that keep what was copied, not to remember it or send it to
/// other devices.
fn private(clipboard: &mut arboard::Clipboard) -> arboard::Set<'_> {
    #[cfg(target_os = "macos")]
    use arboard::SetExtApple as _;
    #[cfg(target_os = "linux")]
    use arboard::SetExtLinux as _;
    #[cfg(windows)]
    use arboard::SetExtWindows as _;
    let set = clipboard.set();
    #[cfg(windows)]
    let set = set.exclude_from_monitoring();
    set.exclude_from_history()
}

#[tauri::command]
fn open_download_page(app: AppHandle) -> Result<()> {
    app.opener()
        .open_url(DOWNLOAD_PAGE, None::<&str>)
        .map_err(|e| Problem::with("browser", e))
}

pub fn run() {
    tauri::Builder::default()
        // Must stay first so a second start only brings up the open window.
        .plugin(tauri_plugin_single_instance::init(|app, args, _| {
            if !shortcut::follow(app, &args) {
                window::show(app);
            }
        }))
        .plugin(tauri_plugin_autostart::Builder::new().arg(IN_TRAY).build())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(
            tauri_plugin_window_state::Builder::new()
                // Whether it is shown depends on how the app was started.
                .with_state_flags(window::STATE)
                // Done when the window is made, which can happen more than once.
                .skip_initial_state("main")
                .build(),
        )
        .setup(|app| {
            let saved = Store::open(app.path().app_local_data_dir()?, app.path().home_dir()?)?;
            store::connect(app.handle(), saved);
            let handle = app.handle().clone();
            let windows = handle.clone();
            let folders = handle.clone();
            std::thread::spawn(move || loop {
                store(&folders).look_for_folders();
                std::thread::sleep(Duration::from_secs(10));
            });
            std::thread::spawn(move || loop {
                desktop::look_for_windows(core(&windows));
                std::thread::sleep(Duration::from_secs(3));
            });
            let watched = handle.clone();
            std::thread::spawn(move || tasks::watch(core(&watched)));
            hotkey::restore(&handle);
            window::follow_mini(&handle);
            tray::create(&handle)?;
            tauri::async_runtime::spawn(news::follow(handle.clone()));
            let args: Vec<String> = std::env::args().collect();
            let quiet = shortcut::follow(&handle, &args);
            if !quiet && !args.iter().any(|arg| arg == IN_TRAY) {
                window::show(&handle);
            }
            tauri::async_runtime::spawn(async move {
                agy::detect(core(&handle)).await;
                publish(&handle);
                loop {
                    accounts::refresh_due(core(&handle)).await;
                    switch::run_due(core(&handle)).await;
                    let looked = shell(&handle).looked.notified();
                    let _ = tokio::time::timeout(Duration::from_secs(30), looked).await;
                }
            });
            Ok(())
        })
        .on_window_event(|window, event| {
            let app = window.app_handle();
            if matches!(event, WindowEvent::Moved(_)) && window.label() == window::MINI {
                window::mini_moved(app);
            }
            if matches!(event, WindowEvent::Focused(true)) && window.label() != window::MINI {
                shell(app).looked.notify_one();
            }
            if matches!(event, WindowEvent::Focused(false)) && window.label() == window::PANEL {
                window::leave_panel(app);
            }
            if let WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                if window.label() == window::PANEL {
                    window::close_panel(app);
                } else if window.label() == window::MINI {
                    let _ = window::turn_mini(app, false);
                } else if store(app).data().settings.close_to_tray {
                    window::hide(app);
                } else {
                    // Said outright, because the small window may still be open.
                    again::quit(store(app));
                    app.exit(0);
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            get_state,
            list_talks,
            pin_talk,
            put_away,
            tag_talk,
            check_account,
            list_commits,
            list_changes,
            list_copies,
            make_copy,
            make_copy_of,
            lost_folder,
            make_copy_again,
            list_branches,
            open_copy,
            show_copy,
            copy_size,
            open_shell,
            copy_changes,
            remove_copy,
            show_terminal,
            dismiss_again,
            read_talk,
            export_talk,
            start_sign_in,
            import_local_sign_in,
            open_sign_in_page,
            finish_sign_in,
            cancel_sign_in,
            edit_account,
            move_account,
            pause_account,
            list_mcp_servers,
            remove_account,
            forget_removed,
            refresh_account,
            refresh_all,
            add_project,
            add_ssh_project,
            add_projects,
            assign_project,
            edit_project,
            tag_project,
            read_rules,
            write_rules,
            list_permissions,
            add_permission,
            remove_permission,
            move_project,
            relocate_project,
            set_project_start,
            list_models,
            list_agents,
            save_message,
            remove_message,
            remove_project,
            restore_project,
            open_project,
            switch_project,
            resume_project,
            open_in_browser,
            search_conversations,
            token_usage,
            list_prices,
            show_window,
            fit_mini,
            fit_panel,
            close_panel,
            quota_history,
            resume_found,
            open_for_import,
            open_app,
            close_app,
            open_app_logs,
            open_folder,
            create_shortcut,
            list_editors,
            open_in_editor,
            open_changed_file,
            copy_text,
            copy_picture,
            save_settings,
            detect_agy,
            report,
            list_conversations,
            list_extras,
            turn_extra,
            install_plugin,
            plugin_commands,
            remove_plugin,
            add_mcp_server,
            known_mcp_server,
            change_mcp_server,
            remove_mcp_server,
            delete_conversations,
            shrink_conversations,
            unshrink_conversation,
            delete_originals,
            count_leftovers,
            delete_leftovers,
            explained,
            take_goal,
            keep_window,
            starts_at_login,
            start_at_login,
            install_agy,
            open_download_page,
            open_help_link,
            copy_help_link,
            open_data_folder,
            check_update,
            open_release_notes,
            save_table,
            save_picture,
            save_backup,
            restore_backup,
            dismiss_recovery,
        ])
        .build(tauri::generate_context!())
        .expect("failed to start Antigravity Agent")
        .run(|_app, event| match event {
            // Without a window the app goes on in the tray, until it is told to quit.
            RunEvent::ExitRequested {
                code: None, api, ..
            } => api.prevent_exit(),
            #[cfg(target_os = "macos")]
            RunEvent::Reopen { .. } => window::show(_app),
            _ => {}
        });
}
