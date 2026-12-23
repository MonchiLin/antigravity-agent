//! The last commits of a project, read with the user's own git. Never changes anything.

use std::path::Path;

use serde::Serialize;
use tokio::process::Command;

/// More than anybody reads through.
const MOST: &str = "200";
/// Between the parts of a commit, and before each one. Neither can be in a message.
const PART: char = '\u{1f}';
const COMMIT: char = '\u{1e}';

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
    let mut command = Command::new("git");
    command
        .arg("-C")
        .arg(folder)
        // A repository can name programs that git then runs. None of them is needed.
        .args([
            "-c",
            "core.fsmonitor=false",
            "-c",
            "log.showSignature=false",
        ])
        .args([
            "log",
            "-n",
            MOST,
            "--no-color",
            "--no-ext-diff",
            "--no-textconv",
        ])
        .args(["--no-merges", "--numstat"])
        .arg(format!("--format={COMMIT}%h{PART}%an{PART}%at{PART}%s"))
        // Only what belongs to the project, if the repository has more.
        .args(["--", "."])
        .env("GIT_OPTIONAL_LOCKS", "0")
        .env("GIT_TERMINAL_PROMPT", "0")
        .kill_on_drop(true);
    #[cfg(windows)]
    command.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    let output = tokio::time::timeout(std::time::Duration::from_secs(15), command.output())
        .await
        .ok()?
        .ok()?;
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
