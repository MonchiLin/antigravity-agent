//! Working copies of a project for tasks that run at the same time: Git worktrees, each
//! with a branch of its own. The project's own files and branch are never touched.
//!
//! They are next to the project, in a folder with its name and ".copies", because tools
//! that look at every file of the project would otherwise find everything twice.

use std::collections::HashSet;
use std::path::{Path, PathBuf};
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
#[serde(rename_all = "camelCase")]
pub struct Copy {
    pub path: String,
    /// Nothing while it isn't on a branch.
    pub branch: Option<String>,
    /// Files with changes that aren't committed. Nothing when git couldn't tell.
    pub open: Option<u32>,
    /// Commits that only this branch has.
    pub ahead: Option<u32>,
    /// The branch wasn't made for the copy, so it stays when the copy is removed.
    pub keeps: bool,
    /// Commits in submodules that aren't on a server. Nothing when git couldn't tell.
    pub sub_ahead: Option<u32>,
    /// Stashes in submodules. Nothing when git couldn't tell.
    pub sub_stashes: Option<u32>,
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

fn git_dir(folder: &Path) -> Command {
    let mut command = Command::new("git");
    command
        .arg("--git-dir")
        .arg(folder)
        .args(["-c", "core.fsmonitor=false"])
        .env("GIT_OPTIONAL_LOCKS", "0")
        .env("GIT_TERMINAL_PROMPT", "0")
        .kill_on_drop(true);
    #[cfg(windows)]
    command.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    command
}

fn failure(stderr: &[u8]) -> Problem {
    let text = String::from_utf8_lossy(stderr);
    let why = text
        .lines()
        .rev()
        .map(str::trim)
        .find(|line| line.starts_with("fatal:") || line.starts_with("error:"))
        .unwrap_or_default();
    Problem::with("copy_git", why)
}

/// What git says, or why it didn't work.
async fn run(command: &mut Command) -> Result<String> {
    let output = tokio::time::timeout(LONGEST, command.output())
        .await
        .map_err(|_| Problem::new("copy_timeout"))?
        .map_err(|e| Problem::with("copy_git", e))?;
    if output.status.success() {
        return Ok(String::from_utf8_lossy(&output.stdout).into_owned());
    }
    Err(failure(&output.stderr))
}

/// Runs a git check whose exit code is 0 (found) or 1 (not found).
async fn status(command: &mut Command) -> Result<bool> {
    let output = tokio::time::timeout(LONGEST, command.output())
        .await
        .map_err(|_| Problem::new("copy_timeout"))?
        .map_err(|e| Problem::with("copy_git", e))?;
    match output.status.code() {
        Some(0) => Ok(true),
        Some(1) => Ok(false),
        _ => Err(failure(&output.stderr)),
    }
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
        let (sub_ahead, sub_stashes) = match submodules(&folder).await {
            Ok(mods) => sub_work(&mods).await,
            Err(_) => (None, None),
        };
        copies.push(Copy {
            // One that is broken doesn't hide the others.
            open: changed(&folder).await.ok(),
            ahead: ahead(&folder, branch.as_deref()).await.ok(),
            keeps: branch.is_some() && branch != made,
            sub_ahead,
            sub_stashes,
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
    // The user can have set Git to leave out new files.
    ask.args(["status", "--porcelain=v1", "-z", "--no-renames"])
        .arg("--untracked-files=normal")
        .env("GIT_OPTIONAL_LOCKS", "0");
    let count = run(&mut ask)
        .await?
        .split('\0')
        .filter(|f| !f.is_empty())
        .count();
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

/// Walks Git's `modules` folder for a copy and finds every submodule repository inside it,
/// including nested ones.
fn collect_modules(dir: &Path, found: &mut Vec<PathBuf>) -> std::io::Result<()> {
    for entry in std::fs::read_dir(dir)? {
        let entry = entry?;
        let path = entry.path();
        if !entry.file_type()?.is_dir() {
            continue;
        }
        if path.join("HEAD").is_file() {
            let nested = path.join("modules");
            found.push(path);
            if std::fs::symlink_metadata(&nested).is_ok_and(|m| m.is_dir()) {
                collect_modules(&nested, found)?;
            }
        } else {
            collect_modules(&path, found)?;
        }
    }
    Ok(())
}

/// Git folders of the submodules initialized in a copy, including ones cloned straight into
/// the submodule's folder and nested ones.
async fn submodules(folder: &Path) -> Result<Vec<PathBuf>> {
    let mut found = Vec::new();
    let modules = gits(folder)
        .map_err(|e| Problem::with("copy_git", e))?
        .join("modules");
    if std::fs::symlink_metadata(&modules).is_ok_and(|m| m.is_dir()) {
        collect_modules(&modules, &mut found).map_err(|e| Problem::with("copy_git", e))?;
    }
    let mut ask = git(folder);
    ask.args(["ls-files", "--stage", "-z"]);
    let text = run(&mut ask).await?;
    for entry in text.split('\0') {
        if let Some((_, rel)) = entry
            .strip_prefix("160000 ")
            .and_then(|rest| rest.split_once('\t'))
        {
            let direct = folder.join(rel).join(".git");
            if std::fs::symlink_metadata(&direct).is_ok_and(|m| m.is_dir()) {
                let nested = direct.join("modules");
                found.push(direct);
                if std::fs::symlink_metadata(&nested).is_ok_and(|m| m.is_dir()) {
                    collect_modules(&nested, &mut found)
                        .map_err(|e| Problem::with("copy_git", e))?;
                }
            }
        }
    }
    Ok(found)
}

/// Commits in a submodule that aren't on any server.
async fn submodule_ahead(gitdir: &Path) -> Result<u32> {
    let mut head = git_dir(gitdir);
    head.args(["rev-parse", "--verify", "-q", "HEAD"]);
    let has_head = status(&mut head).await?;
    let mut ask = git_dir(gitdir);
    ask.args(["rev-list", "--count", "--branches"]);
    if has_head {
        ask.arg("HEAD");
    }
    ask.args(["--not", "--remotes"]);
    run(&mut ask)
        .await?
        .trim()
        .parse()
        .map_err(|_| Problem::new("copy_git"))
}

/// Stashes in a submodule.
async fn submodule_stashes(gitdir: &Path) -> Result<u32> {
    let mut stash = git_dir(gitdir);
    stash.args(["rev-parse", "--verify", "-q", "refs/stash"]);
    if !status(&mut stash).await? {
        return Ok(0);
    }
    let mut ask = git_dir(gitdir);
    ask.args(["rev-list", "--walk-reflogs", "--count", "refs/stash"]);
    let count: u32 = run(&mut ask)
        .await?
        .trim()
        .parse()
        .map_err(|_| Problem::new("copy_git"))?;
    Ok(count.max(1))
}

/// Total commits not on a server and stashes across the given submodules.
/// Nothing for a count if any submodule couldn't be checked.
async fn sub_work(mods: &[PathBuf]) -> (Option<u32>, Option<u32>) {
    let mut commits = Some(0u32);
    let mut stashes = Some(0u32);
    for gitdir in mods {
        commits = match (commits, submodule_ahead(gitdir).await) {
            (Some(total), Ok(n)) => Some(total.saturating_add(n)),
            _ => None,
        };
        stashes = match (stashes, submodule_stashes(gitdir).await) {
            (Some(total), Ok(n)) => Some(total.saturating_add(n)),
            _ => None,
        };
    }
    (commits, stashes)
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
    let mut known = git(&top);
    known.args(["rev-parse", "--verify", "-q", &format!("refs/heads/{name}")]);
    if run(&mut known).await.is_ok() {
        return Err(Problem::with("copy_taken", &name));
    }
    let mut first = git(&top);
    first.args(["rev-parse", "--verify", "-q", "HEAD"]);
    if run(&mut first).await.is_err() {
        return Err(Problem::new("copy_empty"));
    }
    let start = ["-b", &name, "--no-track"];
    add(&top, &folder, &start, "HEAD").await?;
    complete(&top, &folder, &inside, &name).await
}

/// Adds a worktree. The repository's own hooks and filters run, as with every checkout of
/// the user.
async fn add(top: &Path, folder: &Path, how: &[&str], from: &str) -> Result<()> {
    // Git still has those whose folder was deleted without telling it.
    let left = worktrees(top)
        .await?
        .into_iter()
        .any(|w| w.gone && (w.folder == folder || w.branch.as_deref() == Some(from)));
    let mut add = git(top);
    add.args(["worktree", "add"]).args(how);
    if left {
        add.arg("--force");
    }
    run(add.arg("--").arg(folder).arg(from)).await.map(drop)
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
    let made = if branch.remote.is_some() {
        let start = ["--track", "-b", &branch.name];
        add(&top, &folder, &start, &branch.id).await?;
        branch.name.as_str()
    } else {
        add(&top, &folder, &[], &branch.name).await?;
        ""
    };
    complete(&top, &folder, &inside, made).await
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
        let folder = folder.to_owned();
        tokio::task::spawn_blocking(move || unlink(&folder))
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

/// Deletes the directory junctions in a folder, such as those that npm makes for linked
/// packages. Git for Windows goes through them before 2.54 and deletes what they lead to.
/// Later versions leave them behind. It knows symbolic links, which can be part of a commit.
#[cfg(windows)]
fn unlink(folder: &Path) -> std::io::Result<()> {
    use std::os::windows::fs::FileTypeExt;

    for entry in std::fs::read_dir(folder)? {
        let entry = entry?;
        let (path, kind) = (entry.path(), entry.file_type()?);
        if kind.is_symlink_dir() {
            // One that leads nowhere counts as a junction. Git makes links to folders only
            // while they are there.
            if !path.exists() || junction::exists(&path)? {
                std::fs::remove_dir(path)?;
            }
        } else if kind.is_dir() {
            unlink(&path)?;
        }
    }
    Ok(())
}

/// Removes a copy and the branch made for it. Without `force` only when nothing would be lost.
pub async fn remove(project: &Path, path: &str, force: bool) -> Result<()> {
    let copy = find(project, path).await?;
    let commits_stay = copy.keeps || copy.ahead == Some(0);
    let sub_clean = copy.sub_ahead == Some(0) && copy.sub_stashes == Some(0);
    if !force && (copy.open != Some(0) || !commits_stay || !sub_clean) {
        return Err(Problem::new("copy_work"));
    }
    let (top, inside) = place(project).await?;
    let folder = whole(path, &inside);
    let has_submodules = if force {
        false
    } else {
        let mods = submodules(&folder).await?;
        let (sub_ahead, sub_stashes) = sub_work(&mods).await;
        if sub_ahead != Some(0) || sub_stashes != Some(0) {
            return Err(Problem::new("copy_work"));
        }
        !mods.is_empty()
    };
    #[cfg(unix)]
    if in_use(&folder).await {
        return Err(Problem::new("copy_busy"));
    }
    // Windows doesn't move a folder that a program is in. Git would find out only after
    // it has deleted half of it.
    let aside = folder.with_extension("removing");
    std::fs::rename(&folder, &aside).map_err(|_| Problem::new("copy_busy"))?;
    std::fs::rename(&aside, &folder).map_err(|e| Problem::with("copy_git", e))?;
    // Git refuses a worktree with submodules without --force even when they are clean.
    delete(&top, &folder, force || has_submodules).await?;
    // One that was there before, or was checked out there later, is the user's own.
    if let Some(branch) = copy.branch.filter(|_| !copy.keeps) {
        // Checked above: its commits are elsewhere, or the user gave them up.
        let mut delete = git(&top);
        delete.args(["branch", "-D", "--", &branch]);
        run(&mut delete).await?;
    }
    // Only when it was the last one.
    if let Some(home) = home(&top) {
        let _ = std::fs::remove_dir(home);
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn test_dir(label: &str) -> PathBuf {
        let path = std::env::temp_dir().join(format!(
            "antigravity-agent-copies-{label}-{}",
            uuid::Uuid::new_v4()
        ));
        std::fs::create_dir_all(&path).unwrap();
        path
    }

    fn git_ok(dir: &Path, args: &[&str]) -> String {
        let output = std::process::Command::new("git")
            .arg("-C")
            .arg(dir)
            .args(args)
            .output()
            .unwrap();
        assert!(
            output.status.success(),
            "git {:?} failed: {}",
            args,
            String::from_utf8_lossy(&output.stderr)
        );
        String::from_utf8_lossy(&output.stdout).into_owned()
    }

    fn setup_with_submodule(label: &str) -> (PathBuf, PathBuf, PathBuf) {
        let root = test_dir(label);
        let sub_origin = root.join("sub-origin.git");
        let sub_work = root.join("sub-work");
        let main = root.join("main");
        std::fs::create_dir_all(&sub_origin).unwrap();
        std::fs::create_dir_all(&main).unwrap();

        git_ok(&sub_origin, &["init", "--bare", "-b", "main"]);
        git_ok(
            &root,
            &[
                "clone",
                sub_origin.to_str().unwrap(),
                sub_work.to_str().unwrap(),
            ],
        );
        git_ok(&sub_work, &["config", "user.email", "test@example.com"]);
        git_ok(&sub_work, &["config", "user.name", "Test"]);
        std::fs::write(sub_work.join("s.txt"), "hello\n").unwrap();
        git_ok(&sub_work, &["add", "s.txt"]);
        git_ok(&sub_work, &["commit", "-m", "sub init"]);
        git_ok(&sub_work, &["push", "origin", "HEAD:main"]);

        git_ok(&main, &["init", "-b", "main"]);
        git_ok(&main, &["config", "user.email", "test@example.com"]);
        git_ok(&main, &["config", "user.name", "Test"]);
        git_ok(
            &main,
            &[
                "-c",
                "protocol.file.allow=always",
                "submodule",
                "add",
                sub_origin.to_str().unwrap(),
                "sub",
            ],
        );
        git_ok(&main, &["commit", "-m", "add sub"]);

        (root, main, sub_origin)
    }

    #[tokio::test]
    async fn removes_copy_with_clean_submodule() {
        let (root, main, _) = setup_with_submodule("clean");
        let made = make(&main, "wt1").await.unwrap();
        let wt = PathBuf::from(&made.path);
        git_ok(
            &wt,
            &[
                "-c",
                "protocol.file.allow=always",
                "submodule",
                "update",
                "--init",
            ],
        );

        let copy = find(&main, &made.path).await.unwrap();
        assert_eq!(copy.open, Some(0));
        assert_eq!(copy.ahead, Some(0));
        assert_eq!(copy.sub_ahead, Some(0));
        assert_eq!(copy.sub_stashes, Some(0));

        let result = remove(&main, &made.path, false).await;
        let _ = std::fs::remove_dir_all(&root);
        assert!(
            result.is_ok(),
            "expected clean submodule copy to be removed, got {result:?}"
        );
        assert!(!wt.exists());
    }

    #[tokio::test]
    async fn blocks_removal_with_unpushed_submodule_commit_on_branch() {
        let (root, main, _) = setup_with_submodule("branch-commit");
        let made = make(&main, "wt1").await.unwrap();
        let wt = PathBuf::from(&made.path);
        let sub = wt.join("sub");
        git_ok(
            &wt,
            &[
                "-c",
                "protocol.file.allow=always",
                "submodule",
                "update",
                "--init",
            ],
        );
        let orig = git_ok(&sub, &["rev-parse", "HEAD"]).trim().to_owned();
        git_ok(&sub, &["config", "user.email", "test@example.com"]);
        git_ok(&sub, &["config", "user.name", "Test"]);
        git_ok(&sub, &["checkout", "-b", "local-work"]);
        std::fs::write(sub.join("s.txt"), "changed\n").unwrap();
        git_ok(&sub, &["commit", "-am", "local commit"]);
        // Detach back to the commit the project wants so `git status` shows nothing.
        git_ok(&sub, &["checkout", "--detach", &orig]);

        let copy = find(&main, &made.path).await.unwrap();
        assert_eq!(copy.open, Some(0));
        assert_eq!(copy.sub_ahead, Some(1));
        assert_eq!(copy.sub_stashes, Some(0));

        let refused = remove(&main, &made.path, false).await;
        assert_eq!(refused.unwrap_err().code, "copy_work");
        assert!(wt.exists());

        remove(&main, &made.path, true).await.unwrap();
        let _ = std::fs::remove_dir_all(&root);
        assert!(!wt.exists());
    }

    #[tokio::test]
    async fn blocks_removal_with_detached_submodule_commit() {
        let (root, main, _) = setup_with_submodule("detached-commit");
        let made = make(&main, "wt1").await.unwrap();
        let wt = PathBuf::from(&made.path);
        let sub = wt.join("sub");
        git_ok(
            &wt,
            &[
                "-c",
                "protocol.file.allow=always",
                "submodule",
                "update",
                "--init",
            ],
        );
        git_ok(&sub, &["config", "user.email", "test@example.com"]);
        git_ok(&sub, &["config", "user.name", "Test"]);
        std::fs::write(sub.join("s.txt"), "detached\n").unwrap();
        git_ok(&sub, &["commit", "-am", "detached commit"]);

        let copy = find(&main, &made.path).await.unwrap();
        assert_eq!(copy.sub_ahead, Some(1));
        assert_eq!(copy.sub_stashes, Some(0));
        assert_eq!(remove(&main, &made.path, false).await.unwrap_err().code, "copy_work");
        let _ = std::fs::remove_dir_all(&root);
    }

    #[tokio::test]
    async fn blocks_removal_with_submodule_stash() {
        let (root, main, _) = setup_with_submodule("stash");
        let made = make(&main, "wt1").await.unwrap();
        let wt = PathBuf::from(&made.path);
        let sub = wt.join("sub");
        git_ok(
            &wt,
            &[
                "-c",
                "protocol.file.allow=always",
                "submodule",
                "update",
                "--init",
            ],
        );
        git_ok(&sub, &["config", "user.email", "test@example.com"]);
        git_ok(&sub, &["config", "user.name", "Test"]);
        std::fs::write(sub.join("s.txt"), "stashed\n").unwrap();
        git_ok(&sub, &["stash", "push", "-m", "wip"]);

        let copy = find(&main, &made.path).await.unwrap();
        assert_eq!(copy.open, Some(0));
        assert_eq!(copy.sub_ahead, Some(0));
        assert_eq!(copy.sub_stashes, Some(1));
        assert_eq!(remove(&main, &made.path, false).await.unwrap_err().code, "copy_work");

        remove(&main, &made.path, true).await.unwrap();
        let _ = std::fs::remove_dir_all(&root);
        assert!(!wt.exists());
    }

    #[tokio::test]
    async fn blocks_existing_branch_copy_with_submodule_work() {
        let (root, main, _) = setup_with_submodule("keeps-branch");
        git_ok(&main, &["branch", "existing"]);
        let made = make_of(&main, "refs/heads/existing").await.unwrap();
        let wt = PathBuf::from(&made.path);
        let sub = wt.join("sub");
        git_ok(
            &wt,
            &[
                "-c",
                "protocol.file.allow=always",
                "submodule",
                "update",
                "--init",
            ],
        );
        git_ok(&sub, &["config", "user.email", "test@example.com"]);
        git_ok(&sub, &["config", "user.name", "Test"]);
        std::fs::write(sub.join("s.txt"), "stashed\n").unwrap();
        git_ok(&sub, &["stash", "push", "-m", "wip"]);

        let copy = find(&main, &made.path).await.unwrap();
        assert!(copy.keeps);
        assert_eq!(copy.sub_stashes, Some(1));
        assert_eq!(remove(&main, &made.path, false).await.unwrap_err().code, "copy_work");
        let _ = std::fs::remove_dir_all(&root);
    }

    #[tokio::test]
    async fn checks_deinitialized_submodule() {
        let (root, main, _) = setup_with_submodule("deinit");
        let made = make(&main, "wt1").await.unwrap();
        let wt = PathBuf::from(&made.path);
        let sub = wt.join("sub");
        git_ok(
            &wt,
            &[
                "-c",
                "protocol.file.allow=always",
                "submodule",
                "update",
                "--init",
            ],
        );
        let orig = git_ok(&sub, &["rev-parse", "HEAD"]).trim().to_owned();
        git_ok(&sub, &["config", "user.email", "test@example.com"]);
        git_ok(&sub, &["config", "user.name", "Test"]);
        git_ok(&sub, &["checkout", "-b", "local-work"]);
        std::fs::write(sub.join("s.txt"), "local\n").unwrap();
        git_ok(&sub, &["commit", "-am", "local"]);
        git_ok(&sub, &["checkout", "--detach", &orig]);
        git_ok(&wt, &["submodule", "deinit", "sub"]);

        let copy = find(&main, &made.path).await.unwrap();
        assert_eq!(copy.open, Some(0));
        assert_eq!(copy.sub_ahead, Some(1));
        assert_eq!(remove(&main, &made.path, false).await.unwrap_err().code, "copy_work");

        // Remove the local commit and verify clean deinitialized submodule can be removed.
        let mod_dir = submodules(&wt).await.unwrap().pop().unwrap();
        git_ok(&mod_dir, &["branch", "-D", "local-work"]);
        let copy = find(&main, &made.path).await.unwrap();
        assert_eq!(copy.sub_ahead, Some(0));
        remove(&main, &made.path, false).await.unwrap();
        let _ = std::fs::remove_dir_all(&root);
        assert!(!wt.exists());
    }

    #[tokio::test]
    async fn checks_nested_submodule() {
        let root = test_dir("nested");
        let inner_origin = root.join("inner-origin.git");
        let inner_work = root.join("inner-work");
        let outer_origin = root.join("outer-origin.git");
        let outer_work = root.join("outer-work");
        let main = root.join("main");
        for dir in [&inner_origin, &outer_origin, &main] {
            std::fs::create_dir_all(dir).unwrap();
        }

        git_ok(&inner_origin, &["init", "--bare", "-b", "main"]);
        git_ok(
            &root,
            &[
                "clone",
                inner_origin.to_str().unwrap(),
                inner_work.to_str().unwrap(),
            ],
        );
        git_ok(&inner_work, &["config", "user.email", "test@example.com"]);
        git_ok(&inner_work, &["config", "user.name", "Test"]);
        std::fs::write(inner_work.join("i.txt"), "inner\n").unwrap();
        git_ok(&inner_work, &["add", "i.txt"]);
        git_ok(&inner_work, &["commit", "-m", "inner init"]);
        git_ok(&inner_work, &["push", "origin", "HEAD:main"]);

        git_ok(&outer_origin, &["init", "--bare", "-b", "main"]);
        git_ok(
            &root,
            &[
                "clone",
                outer_origin.to_str().unwrap(),
                outer_work.to_str().unwrap(),
            ],
        );
        git_ok(&outer_work, &["config", "user.email", "test@example.com"]);
        git_ok(&outer_work, &["config", "user.name", "Test"]);
        git_ok(
            &outer_work,
            &[
                "-c",
                "protocol.file.allow=always",
                "submodule",
                "add",
                inner_origin.to_str().unwrap(),
                "inner",
            ],
        );
        git_ok(&outer_work, &["commit", "-m", "add inner"]);
        git_ok(&outer_work, &["push", "origin", "HEAD:main"]);

        git_ok(&main, &["init", "-b", "main"]);
        git_ok(&main, &["config", "user.email", "test@example.com"]);
        git_ok(&main, &["config", "user.name", "Test"]);
        git_ok(
            &main,
            &[
                "-c",
                "protocol.file.allow=always",
                "submodule",
                "add",
                outer_origin.to_str().unwrap(),
                "outer",
            ],
        );
        git_ok(&main, &["commit", "-m", "add outer"]);

        let made = make(&main, "wt1").await.unwrap();
        let wt = PathBuf::from(&made.path);
        git_ok(
            &wt,
            &[
                "-c",
                "protocol.file.allow=always",
                "submodule",
                "update",
                "--init",
                "--recursive",
            ],
        );
        let inner = wt.join("outer").join("inner");
        let orig = git_ok(&inner, &["rev-parse", "HEAD"]).trim().to_owned();
        git_ok(&inner, &["config", "user.email", "test@example.com"]);
        git_ok(&inner, &["config", "user.name", "Test"]);
        git_ok(&inner, &["checkout", "-b", "nested-work"]);
        std::fs::write(inner.join("i.txt"), "nested change\n").unwrap();
        git_ok(&inner, &["commit", "-am", "nested commit"]);
        git_ok(&inner, &["checkout", "--detach", &orig]);

        let copy = find(&main, &made.path).await.unwrap();
        assert_eq!(copy.sub_ahead, Some(1));
        assert_eq!(copy.sub_stashes, Some(0));
        assert_eq!(remove(&main, &made.path, false).await.unwrap_err().code, "copy_work");

        let _ = std::fs::remove_dir_all(&root);
    }

    #[tokio::test]
    async fn checks_directly_cloned_submodule() {
        let (root, main, sub_origin) = setup_with_submodule("direct-clone");
        let made = make(&main, "wt1").await.unwrap();
        let wt = PathBuf::from(&made.path);
        let sub = wt.join("sub");
        std::fs::remove_dir_all(&sub).unwrap();
        git_ok(
            &wt,
            &[
                "clone",
                sub_origin.to_str().unwrap(),
                sub.to_str().unwrap(),
            ],
        );

        let copy = find(&main, &made.path).await.unwrap();
        assert_eq!(copy.sub_ahead, Some(0));
        assert_eq!(copy.sub_stashes, Some(0));

        // Add a local commit on a branch and detach back.
        let orig = git_ok(&sub, &["rev-parse", "HEAD"]).trim().to_owned();
        git_ok(&sub, &["config", "user.email", "test@example.com"]);
        git_ok(&sub, &["config", "user.name", "Test"]);
        git_ok(&sub, &["checkout", "-b", "direct-work"]);
        std::fs::write(sub.join("s.txt"), "direct\n").unwrap();
        git_ok(&sub, &["commit", "-am", "direct commit"]);
        git_ok(&sub, &["checkout", "--detach", &orig]);

        let copy = find(&main, &made.path).await.unwrap();
        assert_eq!(copy.sub_ahead, Some(1));
        assert_eq!(remove(&main, &made.path, false).await.unwrap_err().code, "copy_work");

        git_ok(&sub, &["branch", "-D", "direct-work"]);
        remove(&main, &made.path, false).await.unwrap();
        let _ = std::fs::remove_dir_all(&root);
        assert!(!wt.exists());
    }

    #[tokio::test]
    async fn keeps_locked_copy_with_clean_submodule() {
        let (root, main, _) = setup_with_submodule("locked");
        let made = make(&main, "wt1").await.unwrap();
        let wt = PathBuf::from(&made.path);
        git_ok(
            &wt,
            &[
                "-c",
                "protocol.file.allow=always",
                "submodule",
                "update",
                "--init",
            ],
        );
        git_ok(&main, &["worktree", "lock", wt.to_str().unwrap()]);

        let result = remove(&main, &made.path, false).await;
        assert!(result.is_err());
        assert!(wt.exists());

        git_ok(&main, &["worktree", "unlock", wt.to_str().unwrap()]);
        let _ = std::fs::remove_dir_all(&root);
    }

    #[tokio::test]
    async fn handles_unborn_submodule_and_reflogless_stash() {
        let root = test_dir("unborn-stash");
        let empty = root.join("empty");
        std::fs::create_dir_all(&empty).unwrap();
        git_ok(&empty, &["init", "-b", "main"]);
        let gitdir = empty.join(".git");
        assert_eq!(submodule_ahead(&gitdir).await.unwrap(), 0);
        assert_eq!(submodule_stashes(&gitdir).await.unwrap(), 0);

        git_ok(&empty, &["config", "user.email", "test@example.com"]);
        git_ok(&empty, &["config", "user.name", "Test"]);
        std::fs::write(empty.join("a.txt"), "a\n").unwrap();
        git_ok(&empty, &["add", "a.txt"]);
        git_ok(&empty, &["commit", "-m", "first"]);
        let head = git_ok(&empty, &["rev-parse", "HEAD"]).trim().to_owned();
        git_ok(&empty, &["update-ref", "refs/stash", &head]);
        assert_eq!(submodule_stashes(&gitdir).await.unwrap(), 1);
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn serializes_copy_with_camel_case_fields() {
        let copy = Copy {
            path: "p".into(),
            branch: Some("b".into()),
            open: Some(0),
            ahead: Some(0),
            keeps: false,
            sub_ahead: Some(2),
            sub_stashes: Some(1),
        };
        let value = serde_json::to_value(copy).unwrap();
        assert_eq!(value["subAhead"], 2);
        assert_eq!(value["subStashes"], 1);
    }
}
