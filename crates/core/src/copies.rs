//! Working copies of a project for tasks that run at the same time: Git worktrees, each
//! with a branch of its own. The project's own files and branch are never touched.
//!
//! They are next to the project, in a folder with its name and ".copies", because tools
//! that look at every file of the project would otherwise find everything twice.

use std::collections::HashSet;
use std::path::{Component, Path, PathBuf};
use std::time::Duration;

use serde::Serialize;
use tokio::process::Command;

use crate::commits;
use crate::leftovers;
use crate::model::{Problem, Project, Result};
use crate::switch::plain;

/// Checking out a large repository takes a while.
const LONGEST: Duration = Duration::from_secs(300);
const ENDING: &str = ".copies";

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Copy {
    pub path: String,
    /// Nothing while it isn't on a branch.
    pub branch: Option<String>,
    /// Files with changes that aren't committed. Nothing when git couldn't tell.
    pub open: Option<u32>,
    /// Commits that only this branch has.
    pub ahead: Option<u32>,
    /// Submodules with commits or stashes that are nowhere else. Git keeps those with the
    /// copy, so they go with it even if the branch stays. Nothing when git couldn't tell.
    pub submodules: Option<Vec<String>>,
    /// The branch wasn't made for the copy, so it stays when the copy is removed.
    pub keeps: bool,
}

/// A branch that a copy can be made of.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Branch {
    /// Git's full name for it, such as "refs/heads/login".
    pub id: String,
    pub name: String,
    /// The server it is on, if it isn't here yet.
    pub remote: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct Branches {
    /// Those with the latest commits first.
    pub list: Vec<Branch>,
    /// There are too many to list all.
    pub more: bool,
}

const MOST_BRANCHES: usize = 200;
/// A file in Git's own folder of a copy. It has the name of the branch that was made for the
/// copy, or is empty if there was one already. Git deletes it together with the copy.
const MADE: &str = "antigravity-agent-branch";

/// The folder that a folder in a copy stands for, and the name of the copy.
fn origin(folder: &Path) -> Option<(PathBuf, String)> {
    let text = folder.to_string_lossy().replace('\\', "/");
    let mut parts: Vec<&str> = text.trim_end_matches('/').split('/').collect();
    let at = parts.iter().rposition(|part| {
        part.strip_suffix(ENDING)
            .is_some_and(|name| !name.is_empty())
    })?;
    if at + 1 >= parts.len() {
        return None;
    }
    let name = parts.remove(at + 1).to_owned();
    parts[at] = parts[at].strip_suffix(ENDING)?;
    Some((PathBuf::from(parts.join("/")), name))
}

/// The project a folder belongs to, also when it is in a copy, and what to call it.
pub fn project<'a>(projects: &'a [Project], folder: &Path) -> Option<(&'a Project, String)> {
    let at = |folder: &Path| {
        let wanted = plain(folder);
        projects
            .iter()
            .find(|p| plain(Path::new(&p.path)) == wanted)
    };
    if let Some(project) = at(folder) {
        return Some((project, project.name.clone()));
    }
    let (folder, copy) = origin(folder)?;
    let project = at(&folder)?;
    Some((project, format!("{} / {copy}", project.name)))
}

fn git(folder: &Path) -> Command {
    let mut command = as_set(folder);
    // Without it Git for Windows neither sees nor deletes files with longer paths than 260
    // characters.
    command.args(["-c", "core.longpaths=true"]);
    command
}

/// Git with the limits that the user's own has.
fn as_set(folder: &Path) -> Command {
    let mut command = Command::new("git");
    command
        .arg("-C")
        .arg(folder)
        .args(["-c", "core.fsmonitor=false"])
        .env("GIT_TERMINAL_PROMPT", "0")
        .kill_on_drop(true);
    #[cfg(windows)]
    command.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    command
}

/// What git says, or why it didn't work.
async fn run(command: &mut Command) -> Result<String> {
    answer(command).await.map(|(said, _)| said)
}

/// The same, with what it says about problems that didn't keep it from going on.
async fn answer(command: &mut Command) -> Result<(String, String)> {
    let output = tokio::time::timeout(LONGEST, command.output())
        .await
        .map_err(|_| Problem::new("copy_timeout"))?
        .map_err(|e| Problem::with("copy_git", e))?;
    let text = String::from_utf8_lossy(&output.stderr).into_owned();
    if output.status.success() {
        return Ok((String::from_utf8_lossy(&output.stdout).into_owned(), text));
    }
    if text.contains("Filename too long") {
        return Err(Problem::new("copy_long"));
    }
    let why = text
        .lines()
        .rev()
        .map(str::trim)
        .find(|line| line.starts_with("fatal:") || line.starts_with("error:"))
        .unwrap_or_default();
    Err(Problem::with("copy_git", why))
}

/// The folder of the repository a project is in, and where the project is in it.
async fn place(project: &Path) -> Result<(PathBuf, PathBuf)> {
    let none = || Problem::new("copy_no_repository");
    let mut ask = git(project);
    ask.args(["rev-parse", "--show-toplevel", "--show-prefix"]);
    let text = run(&mut ask).await.map_err(|_| none())?;
    let mut lines = text.lines();
    let top = lines
        .next()
        .filter(|top| !top.is_empty())
        .ok_or_else(none)?;
    Ok((
        PathBuf::from(top),
        PathBuf::from(lines.next().unwrap_or_default()),
    ))
}

/// Where the copies of a repository are.
fn home(top: &Path) -> Option<PathBuf> {
    let name = top.file_name()?.to_string_lossy().into_owned();
    Some(top.with_file_name(format!("{name}{ENDING}")))
}

/// A name for a branch and a folder: letters, digits and dashes, whatever was typed.
fn name(text: &str) -> Option<String> {
    let mut name = String::new();
    for c in text.trim().chars() {
        if c.is_alphanumeric() || c == '_' {
            name.push(c);
        } else if !name.is_empty() && !name.ends_with('-') {
            name.push('-');
        }
        if name.chars().count() >= 60 {
            break;
        }
    }
    let name = name.trim_end_matches('-').to_owned();
    // Windows has devices with these names.
    let taken = ["con", "prn", "aux", "nul"].contains(&name.to_lowercase().as_str());
    (!name.is_empty() && !taken).then_some(name)
}

/// What Git knows about a folder of the repository.
struct Worktree {
    folder: PathBuf,
    branch: Option<String>,
    /// The folder was deleted without telling Git. Not one that was locked, which is what
    /// Git has for disks that aren't always there.
    gone: bool,
}

async fn worktrees(top: &Path) -> Result<Vec<Worktree>> {
    let mut ask = git(top);
    // Without -z, which came with Git 2.36. Ubuntu 22.04 has 2.34.
    ask.args(["worktree", "list", "--porcelain"]);
    let text = run(&mut ask).await?;
    let read = |entry: &str| {
        let field = |name: &str| entry.lines().find_map(|line| line.strip_prefix(name));
        Some(Worktree {
            folder: field("worktree ")?.into(),
            branch: field("branch refs/heads/").map(str::to_owned),
            gone: field("prunable").is_some(),
        })
    };
    Ok(text.split("\n\n").filter_map(read).collect())
}

/// The copies that were made here. Worktrees from elsewhere aren't this app's business.
pub async fn list(project: &Path) -> Result<Vec<Copy>> {
    let (top, inside) = place(project).await?;
    let Some(home) = home(&top) else {
        return Ok(Vec::new());
    };
    let mut copies = Vec::new();
    for Worktree { folder, branch, .. } in worktrees(&top).await? {
        if !folder.starts_with(&home) || !folder.is_dir() {
            continue;
        }
        let made = made_for(&folder);
        // One that is broken doesn't hide the others.
        let submodules = submodules(&folder).await.ok();
        // Git follows a link in the place of a submodule. If that leads back to the copy, it
        // goes round in circles.
        let changed = match &submodules {
            Some(all) if !all.linked => changed(&folder).await.ok(),
            _ => None,
        };
        copies.push(Copy {
            open: changed
                .zip(submodules.as_ref())
                .map(|(changed, all)| changed.saturating_add(all.files)),
            ahead: ahead(&folder, branch.as_deref()).await.ok(),
            submodules: submodules.filter(|all| !all.linked).map(|all| all.own),
            keeps: branch.is_some() && branch != made,
            path: written(&folder, &inside),
            branch,
        });
    }
    Ok(copies)
}

/// The project's folder in a copy, always written the same way.
fn written(folder: &Path, inside: &Path) -> String {
    let path: PathBuf = folder.join(inside).components().collect();
    path.to_string_lossy().into_owned()
}

async fn changed(folder: &Path) -> Result<u32> {
    // Looking happens on its own, so nothing the repository names may run.
    let filters = commits::filters(folder)
        .await
        .ok_or_else(|| Problem::new("copy_git"))?;
    let mut ask = commits::git(folder, &filters);
    // The user can have set Git to leave out new files, or what is changed in submodules.
    // The first one has to be a setting, or it wouldn't count for the submodules.
    ask.args(["-c", "status.showUntrackedFiles=normal"])
        .args(["status", "--porcelain=v1", "-z", "--no-renames"])
        .arg("--ignore-submodules=none")
        .env("GIT_OPTIONAL_LOCKS", "0")
        .env("LC_ALL", "C");
    let (files, problems) = answer(&mut ask).await?;
    // Then what is new in there is missing from the answer.
    if problems.contains("could not open directory") {
        return Err(Problem::new("copy_git"));
    }
    let count = files.split('\0').filter(|f| !f.is_empty()).count();
    Ok(u32::try_from(count).unwrap_or(u32::MAX))
}

/// Commits that no other branch has, here or on a server.
async fn ahead(folder: &Path, branch: Option<&str>) -> Result<u32> {
    let mut ask = git(folder);
    ask.args(["rev-list", "--count", "HEAD", "--not"]);
    if let Some(branch) = branch {
        // Together with --branches this has to be without refs/heads/.
        ask.arg(format!("--exclude={branch}"));
    }
    ask.args(["--branches", "--remotes"]);
    Ok(run(&mut ask).await?.trim().parse().unwrap_or(u32::MAX))
}

/// What a copy has in its submodules, and in theirs, that Git doesn't tell about the copy.
#[derive(Default)]
struct Submodules {
    /// Files in the folders of those that aren't in use. Git never looks there.
    files: u32,
    /// Those with commits or stashes that are nowhere else.
    own: Vec<String>,
    /// Git only removes the copy when it is forced to.
    used: bool,
    /// One of them is a link to somewhere else.
    linked: bool,
}

async fn submodules(copy: &Path) -> Result<Submodules> {
    let failed = |e| Problem::with("copy_git", e);
    let kept = gits(copy).map_err(failed)?.join("modules");
    let mut found = Submodules {
        used: kept.is_dir(),
        ..Default::default()
    };
    // Also those whose folder is gone, such as after switching to another branch.
    for repository in repositories(&kept) {
        let name = repository.strip_prefix(&kept).unwrap_or(&repository);
        // The project has its own one of each, next to the folder with all copies.
        let twin = kept.join("../../../modules").join(name);
        if has_own(&repository, is_repository(&twin).then_some(&twin)).await? {
            let name = name.to_string_lossy().replace('\\', "/");
            found.own.push(name.replace("/modules/", "/"));
        }
    }
    let mut folders = vec![copy.to_owned()];
    while let Some(folder) = folders.pop() {
        for path in links(&folder).await? {
            let inner = folder.join(&path);
            if leads_away(&folder, &path) {
                found.linked = true;
                return Ok(found);
            }
            let git = inner.join(".git");
            if !git.exists() {
                let files = std::fs::read_dir(inner).map_or(0, Iterator::count);
                found.files = found
                    .files
                    .saturating_add(files.try_into().unwrap_or(u32::MAX));
                continue;
            }
            found.used = true;
            // One that was added as it is, with its repository in the copy itself.
            if git.is_dir() && has_own(&git, None).await? {
                let name = inner.strip_prefix(copy).unwrap_or(&inner);
                found.own.push(name.to_string_lossy().replace('\\', "/"));
            }
            folders.push(inner);
        }
    }
    found.own.sort();
    Ok(found)
}

/// Whether a folder on the way to this path is a link.
fn leads_away(folder: &Path, path: &str) -> bool {
    let mut at = folder.to_owned();
    path.split('/').any(|part| {
        at.push(part);
        at.symlink_metadata()
            .is_ok_and(|meta| meta.file_type().is_symlink())
    })
}

/// The paths of the submodules that belong to what is checked out in a folder.
async fn links(folder: &Path) -> Result<Vec<String>> {
    let mut ask = git(folder);
    ask.args(["ls-files", "--stage", "-z"]);
    let text = run(&mut ask).await?;
    Ok(text
        .split('\0')
        .filter(|entry| entry.starts_with("160000 "))
        .filter_map(|entry| Some(entry.split_once('\t')?.1.to_owned()))
        .collect())
}

fn is_repository(folder: &Path) -> bool {
    folder.join("HEAD").is_file() && folder.join("objects").is_dir()
}

/// The repositories of submodules below one of Git's own folders. Names can have slashes.
fn repositories(modules: &Path) -> Vec<PathBuf> {
    let mut found = Vec::new();
    let mut folders = vec![modules.to_owned()];
    while let Some(folder) = folders.pop() {
        if is_repository(&folder) {
            folders.push(folder.join("modules"));
            found.push(folder);
            continue;
        }
        let entries = std::fs::read_dir(folder).into_iter().flatten().flatten();
        folders.extend(
            entries
                .filter(|entry| entry.file_type().is_ok_and(|kind| kind.is_dir()))
                .map(|entry| entry.path()),
        );
    }
    found
}

/// Whether the repository of a submodule has commits or stashes that are neither on a server,
/// as of the last fetch, nor in the project's own repository of it.
async fn has_own(repository: &Path, twin: Option<&PathBuf>) -> Result<bool> {
    let mut ask = bare(repository);
    ask.args(["rev-list", "--ignore-missing"])
        // A tag usually comes from the server, but its commit can be on no branch.
        .args(["--exclude=refs/tags/*", "--all", "--not", "--remotes"])
        .arg(format!("--max-count={MOST_OWN}"))
        // What was only fetched for the commit that the project wants. There is also a file
        // with this name, so Git has to know that it isn't meant.
        .args(["FETCH_HEAD", "--"]);
    let own = run(&mut ask).await?;
    let own: Vec<&str> = own.lines().collect();
    let Some(twin) = twin.filter(|_| !own.is_empty() && own.len() < MOST_OWN) else {
        return Ok(!own.is_empty());
    };
    // A commit that is there as well isn't lost.
    let mut ask = bare(twin);
    ask.args(["rev-list", "--no-walk", "--ignore-missing"])
        .args(&own)
        .arg("--");
    let there = run(&mut ask).await?;
    let there: HashSet<&str> = there.lines().collect();
    Ok(own.iter().any(|commit| !there.contains(commit)))
}

/// More commits than this aren't looked up one by one.
const MOST_OWN: usize = 200;

/// Asks a repository whose folder with the files can be gone.
fn bare(repository: &Path) -> Command {
    let mut ask = git(repository);
    ask.args(["--git-dir=.", "--work-tree=."]);
    ask
}

/// Git's own folder for a copy, whose `.git` is a file that says where it is.
fn gits(folder: &Path) -> std::io::Result<PathBuf> {
    let text = std::fs::read_to_string(folder.join(".git"))?;
    let place = text.strip_prefix("gitdir: ").map(str::trim_end);
    let place = place.ok_or(std::io::ErrorKind::InvalidData)?;
    Ok(folder.join(place))
}

/// The branch that was made for a copy, or nothing if there was one already.
fn made_for(folder: &Path) -> Option<String> {
    match gits(folder).and_then(|gits| std::fs::read_to_string(gits.join(MADE))) {
        Ok(name) => (!name.is_empty()).then_some(name),
        // Copies from before there were notes always have a branch with the folder's name.
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
            let name = folder.file_name()?;
            Some(name.to_string_lossy().into_owned())
        }
        Err(_) => None,
    }
}

/// The branches that a copy can be made of: those that aren't open anywhere, and those of
/// servers that aren't here yet, as of the last fetch.
async fn all_branches(top: &Path) -> Result<Vec<Branch>> {
    let mut ask = git(top);
    ask.arg("remote");
    let text = run(&mut ask).await?;
    let mut remotes: Vec<&str> = text.lines().collect();
    // One can have a name that begins like another's.
    remotes.sort_by_key(|name| std::cmp::Reverse(name.len()));
    let worktrees = worktrees(top).await?;
    let open: HashSet<&str> = worktrees
        .iter()
        .filter(|worktree| !worktree.gone)
        .filter_map(|worktree| worktree.branch.as_deref())
        .collect();
    let mut ask = git(top);
    ask.args([
        "for-each-ref",
        "--sort=-committerdate",
        "--format=%(refname)%00%(symref)",
        "refs/heads",
        "refs/remotes",
    ]);
    let text = run(&mut ask).await?;
    // Another name for a branch, such as a server's HEAD, isn't one of its own.
    let ids: Vec<&str> = text
        .lines()
        .filter_map(|line| line.strip_suffix('\0'))
        .collect();
    let here: HashSet<&str> = ids
        .iter()
        .filter_map(|id| id.strip_prefix("refs/heads/"))
        .collect();
    let branch = |id: &&str| {
        let (name, remote) = if let Some(name) = id.strip_prefix("refs/heads/") {
            (name, None)
        } else {
            let place = id.strip_prefix("refs/remotes/")?;
            remotes.iter().find_map(|remote| {
                let name = place.strip_prefix(remote)?.strip_prefix('/')?;
                Some((name, Some((*remote).to_owned())))
            })?
        };
        let taken = match remote {
            Some(_) => here.contains(name),
            None => open.contains(name),
        };
        (!taken).then(|| Branch {
            id: (*id).to_owned(),
            name: name.to_owned(),
            remote,
        })
    };
    Ok(ids.iter().filter_map(branch).collect())
}

pub async fn branches(project: &Path) -> Result<Branches> {
    let (top, _) = place(project).await?;
    let mut list = all_branches(&top).await?;
    let more = list.len() > MOST_BRANCHES;
    list.truncate(MOST_BRANCHES);
    Ok(Branches { list, more })
}

/// Files that Git ignores but new copies need, such as .env. Other tools use the same name.
const INCLUDE: &str = ".worktreeinclude";

#[derive(Debug, Serialize)]
pub struct Made {
    /// The folder of the project in the copy.
    pub path: String,
    /// Files of the list that couldn't be copied.
    pub missed: Vec<String>,
}

/// The files that are both in the list and ignored. Only their paths, as git writes them.
async fn included(top: &Path) -> Result<Vec<String>> {
    if !top.join(INCLUDE).is_file() {
        return Ok(Vec::new());
    }
    let mut ask = git(top);
    // None of these is tracked.
    ask.args(["ls-files", "--others", "--ignored", "-z"])
        .arg(format!("--exclude-from={INCLUDE}"));
    let listed = run(&mut ask).await?;
    let mut ask = git(top);
    ask.args([
        "ls-files",
        "--others",
        "--ignored",
        "--exclude-standard",
        "-z",
    ]);
    let ignored = run(&mut ask).await?;
    let ignored: HashSet<&str> = ignored.split('\0').collect();
    Ok(listed
        .split('\0')
        .filter(|file| !file.is_empty() && ignored.contains(file))
        .map(str::to_owned)
        .collect())
}

/// Copies them and gives back those that didn't work.
fn bring(from: &Path, to: &Path, files: Vec<String>) -> Vec<String> {
    let copy = |file: &str| -> std::io::Result<()> {
        let (from, to) = (from.join(file), to.join(file));
        // Something the checkout made itself stays.
        if to.symlink_metadata().is_ok() {
            return Ok(());
        }
        if let Some(folder) = to.parent() {
            std::fs::create_dir_all(folder)?;
        }
        std::fs::copy(from, to).map(drop)
    };
    files
        .into_iter()
        .filter(|file| copy(file).is_err())
        .collect()
}

/// Makes a copy with a new branch from what is committed now.
pub async fn make(project: &Path, wanted: &str) -> Result<Made> {
    let name = name(wanted).ok_or_else(|| Problem::new("copy_name"))?;
    let (top, inside) = place(project).await?;
    let folder = home(&top)
        .ok_or_else(|| Problem::new("copy_no_repository"))?
        .join(&name);
    if folder.exists() {
        return Err(Problem::with("copy_taken", &name));
    }
    if has_branch(&top, &name).await {
        return Err(Problem::with("copy_taken", &name));
    }
    if !has(&top, "HEAD").await {
        return Err(Problem::new("copy_empty"));
    }
    add(&top, &folder, Some((&name, "--no-track")), "HEAD").await?;
    complete(&top, &folder, &inside, &name).await
}

async fn has(top: &Path, commit: &str) -> bool {
    let mut ask = git(top);
    ask.args(["rev-parse", "--verify", "-q", commit]);
    run(&mut ask).await.is_ok()
}

async fn has_branch(top: &Path, name: &str) -> bool {
    has(top, &format!("refs/heads/{name}")).await
}

/// Adds a worktree, with a new branch if one is given, and whether that follows the one it
/// begins at. The repository's own hooks and filters run, as with every checkout of the user.
async fn add(top: &Path, folder: &Path, new: Option<(&str, &str)>, from: &str) -> Result<()> {
    // Git still has those whose folder was deleted without telling it.
    let left = worktrees(top)
        .await?
        .into_iter()
        .any(|w| w.gone && (w.folder == folder || w.branch.as_deref() == Some(from)));
    let made = match new {
        Some((branch, _)) if !has_branch(top, branch).await => Some(branch),
        _ => None,
    };
    // Not with longer paths than the user's own Git allows. That one couldn't add anything in
    // the copy then, and neither could agy.
    let mut add = as_set(top);
    add.args(["worktree", "add"]);
    if let Some((branch, follow)) = new {
        add.args([follow, "-b", branch]);
    }
    if left {
        add.arg("--force");
    }
    let added = run(add.arg("--").arg(folder).arg(from)).await.map(drop);
    if added.is_err() {
        // Git deletes the folder again, but not the branch.
        if let (Some(branch), false) = (made, folder.exists()) {
            undo_branch(top, branch, from).await;
        }
        drop_home(top);
    }
    added
}

/// Deletes a branch that was made a moment ago, if it is still where it began.
async fn undo_branch(top: &Path, branch: &str, from: &str) {
    let mut ask = git(top);
    ask.args(["rev-parse", from, &format!("refs/heads/{branch}")]);
    let at = run(&mut ask).await.unwrap_or_default();
    let mut at = at.lines();
    if at.next().is_some_and(|from| at.next() == Some(from)) {
        let mut delete = git(top);
        delete.args(["branch", "-D", "--", branch]);
        // Why there is no copy is more important than a branch that is left.
        let _ = run(&mut delete).await;
    }
}

/// Deletes the folder with all copies when the last one is gone.
fn drop_home(top: &Path) {
    if let Some(home) = home(top) {
        // Fails while there is anything in it.
        let _ = std::fs::remove_dir(home);
    }
}

/// Makes a copy of a branch that is there already, here or on a server.
pub async fn make_of(project: &Path, branch: &str) -> Result<Made> {
    let (top, inside) = place(project).await?;
    let home = home(&top).ok_or_else(|| Problem::new("copy_no_repository"))?;
    // The window only names it, so nothing else can be meant.
    let branch = all_branches(&top)
        .await?
        .into_iter()
        .find(|known| known.id == branch)
        .ok_or_else(|| Problem::new("copy_branch_gone"))?;
    let name = name(&branch.name).unwrap_or_else(|| "branch".into());
    let folder = std::iter::once(name.clone())
        .chain((2..).map(|n| format!("{name}-{n}")))
        .map(|name| home.join(name))
        .find(|folder| !folder.exists())
        .ok_or_else(|| Problem::with("copy_taken", &name))?;
    let made = add_of(&top, &folder, &branch).await?;
    complete(&top, &folder, &inside, made).await
}

/// Adds a worktree for a branch from `all_branches`. Gives back the branch that was made for
/// it, or nothing if it uses one that was here already.
async fn add_of<'a>(top: &Path, folder: &Path, branch: &'a Branch) -> Result<&'a str> {
    if branch.remote.is_some() {
        add(top, folder, Some((&branch.name, "--track")), &branch.id).await?;
        return Ok(&branch.name);
    }
    add(top, folder, None, &branch.name).await?;
    Ok("")
}

/// The folder of a conversation is gone.
#[derive(Debug, Serialize)]
pub struct Lost {
    /// It was in a copy, which can be made again.
    pub again: Option<Again>,
}

/// How a copy that is gone can be made again in the same place.
#[derive(Debug, Serialize)]
pub struct Again {
    pub branch: String,
    pub begins: Begins,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Begins {
    /// The branch is still there, here or on a server.
    Old,
    /// It is open somewhere else, so a new one begins where that one is now.
    Beside,
    /// It is gone, so a new one begins at the project's commit.
    New,
}

struct Plan {
    top: PathBuf,
    inside: PathBuf,
    folder: PathBuf,
    again: Again,
    /// The one that is still there.
    old: Option<Branch>,
    /// Where a new one begins.
    from: String,
}

/// `path` is the project's folder in the copy that is gone, and `branch` the one it was on,
/// if that is known.
async fn plan(project: &Path, path: &Path, branch: Option<&str>) -> Result<Plan> {
    let gone = || Problem::new("copy_gone");
    let (_, name) = origin(path).ok_or_else(gone)?;
    let mut parts = Path::new(&name).components();
    if !matches!(
        (parts.next(), parts.next()),
        (Some(Component::Normal(_)), None)
    ) {
        return Err(gone());
    }
    let (top, inside) = place(project).await?;
    let folder = home(&top).ok_or_else(gone)?.join(&name);
    // It could be another folder that only looks like a copy.
    if plain(&folder.join(&inside)) != plain(path) {
        return Err(gone());
    }
    if folder.exists() {
        return Err(Problem::with("copy_taken", &name));
    }
    let branch = branch.unwrap_or(&name).to_owned();
    let old = all_branches(&top)
        .await?
        .into_iter()
        .find(|known| known.name == branch);
    let (again, from) = if old.is_some() {
        let begins = Begins::Old;
        (Again { branch, begins }, String::new())
    } else if has_branch(&top, &branch).await {
        let mut n = 2;
        while has_branch(&top, &format!("{branch}-{n}")).await {
            n += 1;
        }
        let again = Again {
            branch: format!("{branch}-{n}"),
            begins: Begins::Beside,
        };
        (again, format!("refs/heads/{branch}"))
    } else if !has(&top, "HEAD").await {
        return Err(Problem::new("copy_empty"));
    } else {
        let begins = Begins::New;
        (Again { branch, begins }, "HEAD".to_owned())
    };
    Ok(Plan {
        top,
        inside,
        folder,
        again,
        old,
        from,
    })
}

/// Whether a copy that is gone can be made again, and how.
pub async fn again(project: &Path, path: &Path, branch: Option<&str>) -> Option<Again> {
    plan(project, path, branch)
        .await
        .ok()
        .map(|plan| plan.again)
}

/// Makes a copy again that is gone, so the conversations that began in it can go on.
pub async fn make_again(project: &Path, path: &Path, branch: Option<&str>) -> Result<Made> {
    let plan = plan(project, path, branch).await?;
    let made = if let Some(old) = &plan.old {
        add_of(&plan.top, &plan.folder, old).await?
    } else {
        let new = Some((plan.again.branch.as_str(), "--no-track"));
        add(&plan.top, &plan.folder, new, &plan.from).await?;
        &plan.again.branch
    };
    complete(&plan.top, &plan.folder, &plan.inside, made).await
}

/// Notes which branch was made for a new copy, and brings the files along that Git ignores.
async fn complete(top: &Path, folder: &Path, inside: &Path, made: &str) -> Result<Made> {
    let noted = gits(folder).and_then(|gits| std::fs::write(gits.join(MADE), made));
    if let (Err(e), true) = (noted, made.is_empty()) {
        // Without the note, removing the copy could delete the user's branch.
        delete(top, folder, true).await?;
        return Err(Problem::with("copy_git", e));
    }
    // The copy is there, so a problem from here on is only told.
    let missed = match included(top).await {
        Ok(files) => {
            let (from, to) = (top.to_owned(), folder.to_owned());
            tokio::task::spawn_blocking(move || bring(&from, &to, files))
                .await
                .unwrap_or_else(|_| vec![INCLUDE.to_owned()])
        }
        Err(_) => vec![INCLUDE.to_owned()],
    };
    Ok(Made {
        path: written(folder, inside),
        missed,
    })
}

/// The copy in this folder. The window only names it, so nothing else can be meant.
pub async fn find(project: &Path, path: &str) -> Result<Copy> {
    list(project)
        .await?
        .into_iter()
        .find(|copy| copy.path == path)
        .ok_or_else(|| Problem::new("copy_gone"))
}

/// The bytes in the folder of a copy. Counting takes a while with many files.
pub async fn size(project: &Path, path: &str) -> Result<u64> {
    let copy = find(project, path).await?;
    let (_, inside) = place(project).await?;
    let folder = whole(&copy.path, &inside);
    tokio::task::spawn_blocking(move || leftovers::size(&folder).0)
        .await
        .map_err(|e| Problem::with("unknown", e))
}

/// The folder of a whole copy, given that of the project in it.
fn whole(path: &str, inside: &Path) -> PathBuf {
    Path::new(path)
        .ancestors()
        .nth(inside.components().count())
        .unwrap_or(Path::new(path))
        .to_owned()
}

/// Whether a program works in this folder. Unix would delete it all the same. When that
/// can't be found out, it counts as in use.
#[cfg(unix)]
async fn in_use(folder: &Path) -> bool {
    let Ok(folder) = folder.canonicalize() else {
        return true;
    };
    let places = places().await;
    // This app is somewhere itself, so an empty list means that asking didn't work.
    places.is_empty() || places.iter().any(|place| place.starts_with(&folder))
}

/// The folders that the user's programs are in.
#[cfg(target_os = "linux")]
async fn places() -> Vec<PathBuf> {
    let Ok(all) = std::fs::read_dir("/proc") else {
        return Vec::new();
    };
    all.flatten()
        .filter_map(|process| std::fs::read_link(process.path().join("cwd")).ok())
        .collect()
}

#[cfg(all(unix, not(target_os = "linux")))]
async fn places() -> Vec<PathBuf> {
    let mut ask = Command::new("/usr/sbin/lsof");
    ask.args(["-w", "-n", "-P", "-d", "cwd", "-Fn"])
        .kill_on_drop(true);
    // It also reports a failure when only some programs couldn't be read.
    match tokio::time::timeout(Duration::from_secs(20), ask.output()).await {
        Ok(Ok(output)) => String::from_utf8_lossy(&output.stdout)
            .lines()
            .filter_map(|line| line.strip_prefix('n').map(PathBuf::from))
            .collect(),
        _ => Vec::new(),
    }
}

/// Has Git delete a copy, but nothing that links in it lead to.
async fn delete(top: &Path, folder: &Path, force: bool) -> Result<()> {
    #[cfg(windows)]
    if !stays(folder, force) {
        // Windows takes every name in a path of this kind as it is.
        let folder = folder.canonicalize().unwrap_or_else(|_| folder.to_owned());
        tokio::task::spawn_blocking(move || clear(&folder))
            .await
            .map_err(std::io::Error::other)
            .flatten()
            .map_err(|e| Problem::with("copy_link", e))?;
    }
    let mut away = git(top);
    away.args(["worktree", "remove"]);
    if force {
        away.arg("--force");
    }
    run(away.arg("--").arg(folder)).await.map(drop)
}

/// Whether Git will refuse to remove a copy: one the user locked, or one with submodules.
#[cfg(windows)]
fn stays(folder: &Path, force: bool) -> bool {
    gits(folder).map_or(true, |gits| {
        gits.join("locked").exists() || (!force && gits.join("modules").is_dir())
    })
}

/// Deletes what Git for Windows can't delete in a folder, or not without harm:
///
/// - Directory junctions, such as those that npm makes for linked packages. Before 2.54 it
///   goes through them and deletes what they lead to. Later versions leave them behind. It
///   knows symbolic links, which can be part of a commit.
/// - Files and folders with names that mean something else to Windows, such as the "NUL" that
///   `> NUL` makes in Git Bash.
#[cfg(windows)]
fn clear(folder: &Path) -> std::io::Result<()> {
    use std::os::windows::fs::FileTypeExt;

    for entry in std::fs::read_dir(folder)? {
        let entry = entry?;
        let (path, kind) = (entry.path(), entry.file_type()?);
        let odd = means_something_else(&entry.file_name());
        if kind.is_symlink_dir() {
            // One that leads nowhere counts as a junction. Git makes links to folders only
            // while they are there.
            if odd || !path.exists() || junction::exists(&path)? {
                std::fs::remove_dir(path)?;
            }
        } else if kind.is_dir() {
            clear(&path)?;
            if odd {
                std::fs::remove_dir_all(path)?;
            }
        } else if odd {
            std::fs::remove_file(path)?;
        }
    }
    Ok(())
}

/// Whether Windows takes a name for another one: that of a device, or the same without the
/// dots and spaces at its end. Which ones it does that with depends on its version.
#[cfg(windows)]
fn means_something_else(name: &std::ffi::OsStr) -> bool {
    let path = Path::new(r"C:\").join(name);
    std::path::absolute(&path).map_or(true, |seen| seen.as_os_str() != path.as_os_str())
}

/// Removes a copy and the branch made for it. Without `force` only when nothing would be lost.
pub async fn remove(project: &Path, path: &str, force: bool) -> Result<()> {
    let copy = find(project, path).await?;
    let commits_stay = copy.keeps || copy.ahead == Some(0);
    let nothing_inside = copy.submodules.as_ref().is_some_and(Vec::is_empty);
    if !force && (copy.open != Some(0) || !commits_stay || !nothing_inside) {
        return Err(Problem::new("copy_work"));
    }
    let (top, inside) = place(project).await?;
    let folder = whole(path, &inside);
    #[cfg(unix)]
    if in_use(&folder).await {
        return Err(Problem::new("copy_busy"));
    }
    // Windows doesn't move a folder that a program is in. Git would find out only after
    // it has deleted half of it.
    let aside = folder.with_extension("removing");
    std::fs::rename(&folder, &aside).map_err(|_| Problem::new("copy_busy"))?;
    std::fs::rename(&aside, &folder).map_err(|e| Problem::with("copy_git", e))?;
    // Git doesn't look into submodules, so it would refuse a copy that has some in use. When
    // it is forced it doesn't look at all, so that is done once more right before.
    let used = !force && submodules(&folder).await?.used;
    if used && find(project, path).await? != copy {
        return Err(Problem::new("copy_work"));
    }
    delete(&top, &folder, force || used).await?;
    // One that was there before, or was checked out there later, is the user's own.
    if let Some(branch) = copy.branch.filter(|_| !copy.keeps) {
        // Checked above: its commits are elsewhere, or the user gave them up.
        let mut delete = git(&top);
        delete.args(["branch", "-D", "--", &branch]);
        run(&mut delete).await?;
    }
    drop_home(&top);
    Ok(())
}
