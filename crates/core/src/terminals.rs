//! The terminals on this computer that agy can be opened in.

#[cfg(target_os = "macos")]
use std::path::Path;

use crate::model::Terminal;

#[cfg(windows)]
pub fn terminals() -> Vec<Terminal> {
    let mut found = Vec::new();
    if windows_terminal().is_some() {
        found.push(Terminal {
            id: "wt",
            label: "Windows Terminal",
        });
    }
    found.push(Terminal {
        id: "console",
        label: "PowerShell",
    });
    found
}

#[cfg(windows)]
pub fn windows_terminal() -> Option<std::path::PathBuf> {
    let path = std::path::PathBuf::from(std::env::var_os("LOCALAPPDATA")?)
        .join("Microsoft/WindowsApps/wt.exe");
    // This is an app alias: opening it fails, but its metadata is readable.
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
