//! Where the Antigravity desktop app is installed.

use std::path::{Path, PathBuf};

pub fn find(custom: Option<&str>, real_home: &Path) -> Option<PathBuf> {
    if let Some(path) = custom {
        return Some(PathBuf::from(path)).filter(|p| p.is_file());
    }
    candidates(real_home).into_iter().find(|p| p.is_file())
}

#[cfg(windows)]
fn candidates(real_home: &Path) -> Vec<PathBuf> {
    vec![real_home.join("AppData/Local/Programs/antigravity/Antigravity.exe")]
}

#[cfg(target_os = "macos")]
fn candidates(real_home: &Path) -> Vec<PathBuf> {
    let app = "Applications/Antigravity.app/Contents/MacOS/Antigravity";
    vec![Path::new("/").join(app), real_home.join(app)]
}

#[cfg(target_os = "linux")]
fn candidates(_real_home: &Path) -> Vec<PathBuf> {
    let path = std::env::var_os("PATH").unwrap_or_default();
    std::env::split_paths(&path)
        .map(|dir| dir.join("antigravity"))
        // The app needs its bundled files, so follow links to where it lives.
        .filter_map(|file| file.canonicalize().ok())
        .collect()
}
