//! The last commits of a project, read with the user's own git. Never changes anything.

use std::path::Path;
use std::time::Duration;

use serde::Serialize;
use tokio::process::Command;

/// More than anybody reads through.
const MOST: &str = "200";
/// Between the parts of a commit, and before each one. Neither can be in a message.
const PART: char = '\u{1f}';
const COMMIT: char = '\u{1e}';

/// Without programs that the user set up to show changes, or that the repository names.
const PLAIN: [&str; 3] = ["--no-color", "--no-ext-diff", "--no-textconv"];
const LONGEST: Duration = Duration::from_secs(15);
/// More changed lines of a file, or more files, aren't read by anybody here.
const MOST_TEXT: usize = 100_000;
const MOST_FILES: usize = 200;

/// A repository can name programs that git then runs. None of them is needed.
pub(crate) fn git(folder: &Path, filters: &[String]) -> Command {
    let mut command = Command::new("git");
    command
        .arg("-C")
        .arg(folder)
        .args(["-c", "core.fsmonitor=false"])
        .args(["-c", "log.showSignature=false"])
        .args(["-c", "core.quotePath=false"])
        // For new files with longer paths than 260 characters on Windows.
        .args(["-c", "core.longpaths=true"]);
    for name in filters {
        // Some repositories insist on their filter, which would then be an error.
        for (key, value) in [
            ("clean", ""),
            ("smudge", ""),
            ("process", ""),
            ("required", "false"),
        ] {
            command
                .arg("-c")
                .arg(format!("filter.{name}.{key}={value}"));
        }
    }
    command
        .env("GIT_OPTIONAL_LOCKS", "0")
        .env("GIT_TERMINAL_PROMPT", "0")
        .kill_on_drop(true);
    #[cfg(windows)]
    command.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    command
}

async fn read(mut command: Command) -> Option<Vec<u8>> {
    let output = tokio::time::timeout(LONGEST, command.output())
        .await
        .ok()?
        .ok()?;
    output.status.success().then_some(output.stdout)
}

/// The filters git would run to compare the files on the disk. None when that isn't known.
pub(crate) async fn filters(folder: &Path) -> Option<Vec<String>> {
    let mut command = git(folder, &[]);
    command.args(["config", "--name-only", "-z", "--get-regexp", "^filter\\."]);
    let output = tokio::time::timeout(LONGEST, command.output())
        .await
        .ok()?
        .ok()?;
    // 1 means that there are none.
    if !matches!(output.status.code(), Some(0 | 1)) {
        return None;
    }
    let mut names: Vec<String> = Vec::new();
    for key in String::from_utf8(output.stdout).ok()?.split('\0') {
        // The name can have dots of its own.
        let name = key
            .strip_prefix("filter.")
            .and_then(|rest| rest.rsplit_once('.'));
        if let Some((name, _)) = name {
            // It couldn't be turned off on the command line.
            if name.contains(['=', '\n']) {
                return None;
            }
            if !names.iter().any(|known| known == name) {
                names.push(name.to_owned());
            }
        }
    }
    Some(names)
}

#[derive(Debug, PartialEq, Serialize)]
pub struct Changed {
    pub path: String,
    pub added: u32,
    pub removed: u32,
    /// The changed parts as git writes them. Empty for a binary or a very long file.
    pub text: String,
}

#[derive(Debug, Serialize)]
pub struct Changes {
    pub files: Vec<Changed>,
    /// Files that aren't in the list because there are too many.
    pub more: usize,
}

/// What one commit changed.
pub async fn of_commit(folder: &Path, id: &str) -> Option<Changes> {
    // Becomes part of a command.
    if id.len() < 4 || !id.chars().all(|c| c.is_ascii_hexdigit()) {
        return None;
    }
    let mut command = git(folder, &[]);
    command
        .arg("show")
        .args(PLAIN)
        .args(["--format=", "--no-renames", id, "--", "."]);
    Some(limited(split(&String::from_utf8_lossy(
        &read(command).await?,
    ))))
}

/// What isn't committed yet, new files included. None when the folder isn't in a repository.
pub async fn open(folder: &Path) -> Option<Changes> {
    compared(folder, None).await
}

/// Everything that is different in a copy of a project since it was made, committed or not.
/// What the project itself got since then isn't part of it.
pub async fn of_copy(copy: &Path, project: &Path) -> Option<Changes> {
    let line = |text: Vec<u8>| {
        let text = String::from_utf8(text).ok()?.trim().to_owned();
        text.chars().all(|c| c.is_ascii_hexdigit()).then_some(text)
    };
    let mut head = git(project, &[]);
    head.args(["rev-parse", "--verify", "-q", "HEAD"]);
    let head = line(read(head).await?)?;
    let mut base = git(copy, &[]);
    base.args(["merge-base", "HEAD", &head]);
    let base = line(read(base).await?)?;
    compared(copy, Some(&base)).await
}

/// The files on the disk against a commit, or against the last one.
async fn compared(folder: &Path, with: Option<&str>) -> Option<Changes> {
    let filters = filters(folder).await?;
    let mut diff = git(folder, &filters);
    diff.arg("diff")
        .args(PLAIN)
        .args(["--no-renames", "--relative"]);
    // Before the first commit there is nothing to compare with.
    let mut first = git(folder, &filters);
    first.args(["rev-parse", "--verify", "-q", "HEAD"]);
    if read(first).await.is_some() {
        diff.arg(with.unwrap_or("HEAD"));
    }
    diff.args(["--", "."]);
    let mut files = split(&String::from_utf8_lossy(&read(diff).await?));
    let mut others = git(folder, &filters);
    others.args([
        "ls-files",
        "-z",
        "--others",
        "--exclude-standard",
        "--",
        ".",
    ]);
    let others = read(others).await?;
    for name in others.split(|b| *b == 0).filter(|name| !name.is_empty()) {
        let path = String::from_utf8_lossy(name).into_owned();
        // Only counted from there on.
        let file = if files.len() < MOST_FILES {
            new_file(folder, path)
        } else {
            empty(path)
        };
        files.push(file);
    }
    Some(limited(files))
}

fn empty(path: String) -> Changed {
    Changed {
        path,
        added: 0,
        removed: 0,
        text: String::new(),
    }
}

fn new_file(folder: &Path, path: String) -> Changed {
    let file = folder.join(&path);
    // A link could lead out of the project, and a pipe would never end.
    let small = std::fs::symlink_metadata(&file)
        .is_ok_and(|meta| meta.is_file() && meta.len() <= MOST_TEXT as u64);
    let text = small.then(|| std::fs::read(&file).ok()).flatten();
    let Some(text) = text.filter(|bytes| !bytes.contains(&0)) else {
        return empty(path);
    };
    let text = String::from_utf8_lossy(&text);
    let lines: Vec<&str> = text.lines().collect();
    Changed {
        added: u32::try_from(lines.len()).unwrap_or(u32::MAX),
        text: lines
            .iter()
            .fold(format!("@@ -0,0 +1,{} @@\n", lines.len()), |all, line| {
                all + "+" + line + "\n"
            }),
        ..empty(path)
    }
}

fn limited(mut files: Vec<Changed>) -> Changes {
    let more = files.len().saturating_sub(MOST_FILES);
    files.truncate(MOST_FILES);
    Changes { files, more }
}

/// Takes git's output apart into files.
fn split(text: &str) -> Vec<Changed> {
    let mut files: Vec<Changed> = Vec::new();
    let mut inside = false;
    for line in text.lines() {
        if let Some(names) = line.strip_prefix("diff --git ") {
            // Both names are the same, because moved files aren't followed.
            let name = names
                .get(..names.len() / 2)
                .unwrap_or(names)
                .trim_matches('"');
            files.push(empty(name.strip_prefix("a/").unwrap_or(name).to_owned()));
            inside = false;
            continue;
        }
        let Some(file) = files.last_mut() else {
            continue;
        };
        inside |= line.starts_with("@@ ");
        if !inside {
            continue;
        }
        match line.as_bytes().first() {
            Some(b'+') => file.added += 1,
            Some(b'-') => file.removed += 1,
            _ => {}
        }
        if file.text.len() <= MOST_TEXT {
            file.text.push_str(line);
            file.text.push('\n');
        }
    }
    for file in files.iter_mut().filter(|file| file.text.len() > MOST_TEXT) {
        file.text.clear();
    }
    files
}

#[derive(Debug, Serialize)]
pub struct Commit {
    pub id: String,
    pub author: String,
    /// In seconds since 1970.
    pub at: i64,
    pub subject: String,
    pub files: u32,
    pub added: u32,
    pub removed: u32,
}

/// None when the folder isn't in a repository, or git isn't installed.
pub async fn list(folder: &Path) -> Option<Vec<Commit>> {
    let output = git(folder, &[])
        .args(["log", "-n", MOST])
        .args(PLAIN)
        .args(["--no-merges", "--numstat"])
        .arg(format!("--format={COMMIT}%h{PART}%an{PART}%at{PART}%s"))
        // Only what belongs to the project, if the repository has more.
        .args(["--", "."])
        .output();
    let output = tokio::time::timeout(LONGEST, output).await.ok()?.ok()?;
    // A repository without a commit fails as well.
    output
        .status
        .success()
        .then(|| parse(&String::from_utf8_lossy(&output.stdout)))
}

fn parse(text: &str) -> Vec<Commit> {
    text.split(COMMIT)
        .filter_map(|text| {
            let mut lines = text.lines();
            let mut parts = lines.next()?.splitn(4, PART);
            let mut commit = Commit {
                id: parts.next()?.to_owned(),
                author: parts.next()?.to_owned(),
                at: parts.next()?.parse().ok()?,
                subject: parts.next()?.to_owned(),
                files: 0,
                added: 0,
                removed: 0,
            };
            for line in lines.filter(|line| !line.is_empty()) {
                let mut counts = line.split('\t');
                // Binary files have a dash instead.
                let mut next = || counts.next().and_then(|n| n.parse().ok()).unwrap_or(0);
                commit.added += next();
                commit.removed += next();
                commit.files += 1;
            }
            Some(commit)
        })
        .collect()
}
