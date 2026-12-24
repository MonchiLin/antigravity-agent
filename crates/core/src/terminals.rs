//! The terminals on this computer that agy can be opened in.

#[cfg(target_os = "macos")]
use std::path::Path;
#[cfg(windows)]
use std::path::PathBuf;

use crate::model::Terminal;

#[cfg(windows)]
pub fn terminals() -> Vec<Terminal> {
    let ids: &[&str] = if windows_terminal().is_some() {
        &["wt", "wt-pwsh", "console", "pwsh"]
    } else {
        &["console", "pwsh"]
    };
    let seven = powershell_7().is_some();
    // Which PowerShell it is only matters when there is a choice.
    ids.iter()
        .filter(|id| seven || !id.ends_with("pwsh"))
        .map(|id| Terminal {
            id,
            label: match (*id, seven) {
                ("wt", false) => "Windows Terminal",
                ("wt", true) => "Windows Terminal (Windows PowerShell)",
                ("wt-pwsh", _) => "Windows Terminal (PowerShell 7)",
                ("pwsh", _) => "PowerShell 7",
                (_, false) => "PowerShell",
                (_, true) => "Windows PowerShell",
            },
        })
        .collect()
}

#[cfg(windows)]
pub fn windows_terminal() -> Option<PathBuf> {
    alias("wt.exe")
}

/// From the installer, or from the Microsoft Store.
#[cfg(windows)]
pub fn powershell_7() -> Option<PathBuf> {
    std::env::var_os("ProgramFiles")
        .map(|folder| PathBuf::from(folder).join("PowerShell/7/pwsh.exe"))
        .filter(|path| path.is_file())
        .or_else(|| alias("pwsh.exe"))
}

/// A program that an app from the Microsoft Store brings along.
#[cfg(windows)]
fn alias(name: &str) -> Option<PathBuf> {
    let path = PathBuf::from(std::env::var_os("LOCALAPPDATA")?)
        .join("Microsoft/WindowsApps")
        .join(name);
    // Opening it as a file fails, but its metadata is readable.
    std::fs::symlink_metadata(&path).is_ok().then_some(path)
}

#[cfg(target_os = "macos")]
pub fn terminals() -> Vec<Terminal> {
    let mut found = vec![Terminal {
        id: "Terminal",
        label: "Terminal",
    }];
    if Path::new("/Applications/iTerm.app").exists() {
        found.push(Terminal {
            id: "iTerm",
            label: "iTerm",
        });
    }
    found
}

#[cfg(target_os = "linux")]
pub const LINUX_TERMINALS: &[(&str, &str, &[&str])] = &[
    ("gnome-terminal", "GNOME Terminal", &["--"]),
    ("ptyxis", "Ptyxis", &["--"]),
    ("konsole", "Konsole", &["-e"]),
    ("xfce4-terminal", "Xfce Terminal", &["-x"]),
    ("kitty", "kitty", &[]),
    ("alacritty", "Alacritty", &["-e"]),
    ("foot", "foot", &[]),
    ("x-terminal-emulator", "System default", &["-e"]),
    ("xterm", "xterm", &["-e"]),
];

#[cfg(target_os = "linux")]
pub fn terminals() -> Vec<Terminal> {
    let path = std::env::var_os("PATH").unwrap_or_default();
    let dirs: Vec<_> = std::env::split_paths(&path).collect();
    LINUX_TERMINALS
        .iter()
        .filter(|(id, _, _)| dirs.iter().any(|dir| dir.join(id).is_file()))
        .map(|(id, label, _)| Terminal { id, label })
        .collect()
}
