//! Finds the code editors on this computer and opens project folders in them.
//! They start the way the user starts them, without anything from an account.

use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

use serde::Serialize;

use crate::model::{Problem, Result};

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Editor {
    pub id: String,
    pub label: String,
}

/// Where to look. Each system reads only its own column.
#[allow(dead_code)]
struct Known {
    id: &'static str,
    label: &'static str,
    /// Below the folders where programs are installed on Windows.
    windows: &'static [&'static str],
    mac: &'static str,
    /// The command on Linux.
    linux: &'static [&'static str],
}

const KNOWN: &[Known] = &[
    Known {
        id: "vscode",
        label: "VS Code",
        windows: &["Microsoft VS Code/Code.exe"],
        mac: "Visual Studio Code",
        linux: &["code"],
    },
    Known {
        id: "cursor",
        label: "Cursor",
        windows: &["cursor/Cursor.exe"],
        mac: "Cursor",
        linux: &["cursor"],
    },
    Known {
        id: "windsurf",
        label: "Windsurf",
        windows: &["Windsurf/Windsurf.exe"],
        mac: "Windsurf",
        linux: &["windsurf"],
    },
    Known {
        id: "vscodium",
        label: "VSCodium",
        windows: &["VSCodium/VSCodium.exe"],
        mac: "VSCodium",
        linux: &["codium"],
    },
    Known {
        id: "zed",
        label: "Zed",
        windows: &["Zed/Zed.exe"],
        mac: "Zed",
        linux: &["zed", "zeditor"],
    },
    Known {
        id: "sublime",
        label: "Sublime Text",
        windows: &["Sublime Text/sublime_text.exe"],
        mac: "Sublime Text",
        linux: &["subl"],
    },
    Known {
        id: "xcode",
        label: "Xcode",
        windows: &[],
        mac: "Xcode",
        linux: &[],
    },
    Known {
        id: "android-studio",
        label: "Android Studio",
        windows: &["Android/Android Studio/bin/studio64.exe"],
        mac: "Android Studio",
        linux: &["android-studio"],
    },
];

/// JetBrains editors: program name, label, and the start of the folder or app name.
const JETBRAINS: &[(&str, &str, &str)] = &[
    ("idea", "IntelliJ IDEA", "IntelliJ IDEA"),
    ("webstorm", "WebStorm", "WebStorm"),
    ("pycharm", "PyCharm", "PyCharm"),
    ("goland", "GoLand", "GoLand"),
    ("rustrover", "RustRover", "RustRover"),
    ("clion", "CLion", "CLion"),
    ("phpstorm", "PhpStorm", "PhpStorm"),
    ("rider", "Rider", "JetBrains Rider"),
];

pub fn installed(real_home: &Path) -> Vec<Editor> {
    find(real_home)
        .into_iter()
        .map(|(editor, _)| editor)
        .collect()
}

pub fn open(real_home: &Path, id: &str, folder: &Path) -> Result<()> {
    if !folder.is_dir() {
        return Err(Problem::with("folder_missing", folder.display()));
    }
    start(real_home, id, &[folder])
}

/// Opens a file, together with the folder of its project if there is one, so it doesn't
/// end up in the window of another project.
pub fn open_file(real_home: &Path, id: &str, folder: Option<&Path>, file: &Path) -> Result<()> {
    if !file.is_file() {
        return Err(Problem::with("file_missing", file.display()));
    }
    // The others take every path for a file or a project of its own.
    let folders = ["vscode", "cursor", "windsurf", "vscodium", "zed", "sublime"];
    let folder = folder.filter(|f| folders.contains(&id) && file.starts_with(f) && f.is_dir());
    let paths: Vec<&Path> = folder.into_iter().chain([file]).collect();
    start(real_home, id, &paths)
}

fn start(real_home: &Path, id: &str, paths: &[&Path]) -> Result<()> {
    let (_, program) = find(real_home)
        .into_iter()
        .find(|(editor, _)| editor.id == id)
        .ok_or_else(|| Problem::new("editor_missing"))?;
    let mut command = if cfg!(target_os = "macos") {
        let mut command = Command::new("open");
        command.arg("-a").arg(program);
        command
    } else {
        Command::new(program)
    };
    let mut child = command
        .args(paths)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|e| Problem::with("editor_failed", e))?;
    // Collect the exit status so no zombie process is left behind.
    std::thread::spawn(move || child.wait());
    Ok(())
}

fn editor(id: &str, label: &str) -> Editor {
    Editor {
        id: id.into(),
        label: label.into(),
    }
}

#[cfg(windows)]
fn find(real_home: &Path) -> Vec<(Editor, PathBuf)> {
    let roots: Vec<PathBuf> = ["ProgramFiles", "ProgramFiles(x86)"]
        .iter()
        .filter_map(std::env::var_os)
        .map(PathBuf::from)
        .chain([
            real_home.join("AppData/Local/Programs"),
            real_home.join("AppData/Local"),
        ])
        .collect();
    let mut found: Vec<_> = KNOWN
        .iter()
        .filter_map(|known| {
            let path = known
                .windows
                .iter()
                .flat_map(|path| roots.iter().map(move |root| root.join(path)))
                .find(|path| path.is_file())?;
            Some((editor(known.id, known.label), path))
        })
        .collect();
    // Each version has a folder of its own, so the newest one counts.
    let folders: Vec<PathBuf> = roots
        .iter()
        .flat_map(|root| [root.join("JetBrains"), root.clone()])
        .filter_map(|root| std::fs::read_dir(root).ok())
        .flat_map(|entries| entries.flatten().map(|entry| entry.path()))
        .collect();
    for (program, label, start) in JETBRAINS {
        let newest = folders
            .iter()
            .filter(|path| {
                path.file_name()
                    .is_some_and(|name| name.to_string_lossy().starts_with(start))
            })
            .map(|path| path.join(format!("bin/{program}64.exe")))
            .filter(|path| path.is_file())
            .max_by_key(|path| path.metadata().and_then(|m| m.modified()).ok());
        found.extend(newest.map(|path| (editor(program, label), path)));
    }
    found
}

#[cfg(target_os = "macos")]
fn find(real_home: &Path) -> Vec<(Editor, PathBuf)> {
    let folders = [
        PathBuf::from("/Applications"),
        real_home.join("Applications"),
    ];
    let app = |name: &str| {
        folders
            .iter()
            .map(|folder| folder.join(format!("{name}.app")))
            .find(|path| path.is_dir())
    };
    let known = KNOWN
        .iter()
        .filter_map(|known| Some((editor(known.id, known.label), app(known.mac)?)));
    let jetbrains = JETBRAINS.iter().filter_map(|(id, label, name)| {
        // The free editions carry their edition in the name.
        let path = app(name)
            .or_else(|| app(&format!("{name} CE")))
            .or_else(|| app(&format!("{name} Community Edition")))?;
        Some((editor(id, label), path))
    });
    known.chain(jetbrains).collect()
}

#[cfg(target_os = "linux")]
fn find(_real_home: &Path) -> Vec<(Editor, PathBuf)> {
    let path = std::env::var_os("PATH").unwrap_or_default();
    let dirs: Vec<PathBuf> = std::env::split_paths(&path).collect();
    let program = |name: &str| dirs.iter().map(|dir| dir.join(name)).find(|p| p.is_file());
    let known = KNOWN.iter().filter_map(|known| {
        let path = known.linux.iter().find_map(|name| program(name))?;
        Some((editor(known.id, known.label), path))
    });
    let jetbrains = JETBRAINS
        .iter()
        .filter_map(|(id, label, _)| Some((editor(id, label), program(id)?)));
    known.chain(jetbrains).collect()
}
