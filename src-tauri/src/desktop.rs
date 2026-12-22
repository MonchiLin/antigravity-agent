//! Opens the Antigravity desktop app with an account's own home and data.

use std::ffi::OsString;
use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

use tauri::AppHandle;

use crate::model::{Problem, Result};
use crate::store::store;
use crate::{accounts, agy, hub, share};

/// The app's own window data, kept inside the account's home.
const USER_DATA: &str = "antigravity-app";
/// The app and agy use the same sign-in format under different file names.
/// The unified pair comes first, because agy prefers it.
const SIGN_INS: [(&str, &str); 2] = [
    (
        "antigravity-oauth-token-unified",
        "jetski-standalone-oauth-token-unified",
    ),
    ("antigravity-oauth-token", "jetski-standalone-oauth-token"),
];
const UNIFIED_SESSION: &str = "jetski-standalone-oauth-token-unified-session";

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

/// Where the user's own app keeps its window data.
fn real_user_data(real_home: &Path) -> PathBuf {
    real_home.join(if cfg!(windows) {
        "AppData/Roaming/Antigravity"
    } else if cfg!(target_os = "macos") {
        "Library/Application Support/Antigravity"
    } else {
        ".config/Antigravity"
    })
}

pub fn open(app: &AppHandle, account_id: &str) -> Result<()> {
    let account = accounts::find(app, account_id)?;
    let (binary, home, env) = {
        let store = store(app);
        let custom = store.data().settings.app_path.clone();
        let binary =
            find(custom.as_deref(), &store.real_home).ok_or_else(|| Problem::new("app_missing"))?;
        let home = store.account_home(&account.id);
        let env = agy::environment(&home, &store.real_home, account.share_dev_config);
        (binary, home, env)
    };
    // An older app would ignore the switch and use the computer's own sign-in.
    match keeps_sign_in_in_files(&binary) {
        Ok(true) => {}
        Ok(false) => return Err(Problem::new("app_outdated")),
        Err(e) => return Err(Problem::with("app_failed", e)),
    }
    share::refresh_mcp(&home, &store(app).real_home, &account)?;
    let app_data = home.join(USER_DATA);
    if !app_data.exists() {
        let real_app_data = real_user_data(&store(app).real_home);
        // Only the look, so a problem here must not keep the app from opening.
        let _ = share::copy_appearance(&home, &store(app).real_home, &app_data, &real_app_data);
    }
    // A running app would overwrite the change, and already has it.
    if !is_running(&home) {
        // Unreadable settings are left for the app itself to deal with.
        let _ = share::stop_updates(&app_data);
        // An old cache makes the first start slower at worst, so the app opens anyway.
        let _ = clear_old_caches(&binary, &app_data);
    }
    share_sign_in(&home).map_err(|e| Problem::with("storage", e))?;
    start(&binary, &home, &env).map_err(|e| Problem::with("app_failed", e))?;
    hub::check(app, &account.id, home);
    Ok(())
}

fn start(binary: &Path, home: &Path, env: &[(&'static str, OsString)]) -> io::Result<()> {
    let user_data = home.join(USER_DATA);
    fs::create_dir_all(&user_data)?;
    // Without this folder the app takes the account for an upgrade from 1.x and
    // offers to install the separate IDE before it starts.
    fs::create_dir_all(home.join(".gemini/antigravity-ide"))?;
    let mut command = Command::new(binary);
    // The app allows one instance per data folder, so opening an account twice
    // brings its window to the front.
    command
        .arg(format!("--user-data-dir={}", user_data.display()))
        .envs(env.iter().map(|(key, value)| (key, value)))
        .env("ANTIGRAVITY_USER_DATA_DIR", &user_data)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    if let Some(dir) = binary.parent() {
        command.current_dir(dir);
    }
    for key in agy::UNSET {
        command.env_remove(key);
    }
    let mut child = command.spawn()?;
    // Collect the exit status so no zombie process is left behind.
    std::thread::spawn(move || child.wait());
    Ok(())
}

/// Folders the app fills again by itself. They hold no sign-in, setting or
/// conversation; those are in other folders, which must never be added here.
const CACHES: &[&str] = &[
    "Cache",
    "Code Cache",
    "GPUCache",
    "GPUPersistentCache",
    "GrShaderCache",
    "GraphiteDawnCache",
    "ShaderCache",
    "DawnCache",
    "DawnGraphiteCache",
    "DawnWebGPUCache",
];
/// Holds which installation of the app the caches belong to.
const CACHES_OF: &str = ".caches-of";

/// Caches made by another version of the app can keep a window blank, so they
/// go once after every update. Must not run while the window is open.
fn clear_old_caches(binary: &Path, app_data: &Path) -> io::Result<()> {
    let meta = fs::metadata(resources(binary).join("app.asar"))?;
    let changed = meta
        .modified()?
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default();
    let current = format!("{} {}", meta.len(), changed.as_secs());
    let note = app_data.join(CACHES_OF);
    if fs::read_to_string(&note).is_ok_and(|seen| seen == current) {
        return Ok(());
    }
    // Pages kept apart from the main window have caches of their own.
    let mut places = vec![app_data.to_owned()];
    if let Ok(parts) = fs::read_dir(app_data.join("Partitions")) {
        places.extend(parts.flatten().map(|part| part.path()));
    }
    for cache in places
        .iter()
        .flat_map(|place| CACHES.iter().map(|name| place.join(name)))
    {
        match fs::remove_dir_all(&cache) {
            Err(e) if e.kind() != io::ErrorKind::NotFound => return Err(e),
            _ => {}
        }
    }
    fs::create_dir_all(app_data)?;
    fs::write(note, current)
}

/// Whether the account's window is open, judged by the lock its app holds on
/// the data folder.
pub fn is_running(home: &Path) -> bool {
    let data = home.join(USER_DATA);
    #[cfg(windows)]
    {
        // Held open without sharing while the app runs, and left behind after a crash.
        let lock = data.join("lockfile");
        lock.exists() && fs::OpenOptions::new().write(true).open(lock).is_err()
    }
    #[cfg(unix)]
    {
        // A link to "host-pid", which also stays behind after a crash.
        fs::read_link(data.join("SingletonLock"))
            .ok()
            .and_then(|target| target.to_str()?.rsplit('-').next()?.parse().ok())
            // SAFETY: signal 0 only checks whether the process exists.
            .is_some_and(|pid| unsafe { libc::kill(pid, 0) } == 0)
    }
}

/// Copies the account's agy sign-in to where the app looks, unless the app
/// already has one of its own.
fn share_sign_in(home: &Path) -> io::Result<()> {
    let gemini = home.join(".gemini");
    if SIGN_INS.iter().any(|(_, app)| gemini.join(app).exists()) {
        return Ok(());
    }
    for (index, (cli, app)) in SIGN_INS.iter().enumerate() {
        let source = gemini.join("antigravity-cli").join(cli);
        if source.is_file() {
            // Keeps the source's permissions, which agy limits to the user.
            fs::copy(source, gemini.join(app))?;
            if index == 0 {
                fs::write(gemini.join(UNIFIED_SESSION), "")?;
            }
            return Ok(());
        }
    }
    Ok(())
}

/// Makes the app take over agy's sign-in again the next time it opens.
pub fn forget_sign_in(home: &Path) {
    let gemini = home.join(".gemini");
    for name in SIGN_INS
        .iter()
        .map(|(_, app)| *app)
        .chain([UNIFIED_SESSION])
    {
        let _ = fs::remove_file(gemini.join(name));
    }
}

/// The window data can hold cookies, so it is deleted instead of recycled.
pub fn remove_window_data(home: &Path) -> io::Result<()> {
    match fs::remove_dir_all(home.join(USER_DATA)) {
        Err(e) if e.kind() != io::ErrorKind::NotFound => Err(e),
        _ => Ok(()),
    }
}

/// The app's own files, next to its program.
fn resources(binary: &Path) -> PathBuf {
    let dir = binary.parent().unwrap_or(Path::new(""));
    if cfg!(target_os = "macos") {
        dir.join("../Resources")
    } else {
        dir.join("resources")
    }
}

fn keeps_sign_in_in_files(binary: &Path) -> io::Result<bool> {
    let name = if cfg!(windows) {
        "language_server.exe"
    } else {
        "language_server"
    };
    agy::keeps_accounts_apart(&resources(binary).join("bin").join(name))
}
