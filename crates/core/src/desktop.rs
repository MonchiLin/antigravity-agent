//! Opens the Antigravity desktop app with an account's own home and data.

use std::collections::HashSet;
use std::ffi::OsString;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};
use std::{fs, io};

use crate::core::Core;
use crate::hub::AppAccount;
use crate::model::{Problem, Result};
use crate::{accounts, agy, git, hub, share};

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
/// An app that fails within this time most likely never opened properly.
const STARTING: Duration = Duration::from_secs(60);
const UNIFIED_SESSION: &str = "jetski-standalone-oauth-token-unified-session";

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

pub fn open(app: &Core, account_id: &str) -> Result<()> {
    let account = accounts::usable(app, account_id)?;
    // The first time, the app gets a copy of agy's sign-in.
    accounts::check_known(&account).map_err(|_| Problem::with("account_other", &account.name))?;
    let (binary, home, env) = {
        let store = app.store();
        let custom = store.data().settings.app_path.clone();
        let binary =
            find(custom.as_deref(), &store.real_home).ok_or_else(|| Problem::new("app_missing"))?;
        let home = store.account_home(&account.id);
        let env = git::environment(&home, &store.real_home, &account)?;
        (binary, home, env)
    };
    // An older app would ignore the switch and use the computer's own sign-in.
    match keeps_sign_in_in_files(&binary) {
        Ok(true) => {}
        Ok(false) => return Err(Problem::new("app_outdated")),
        Err(e) => return Err(Problem::with("app_failed", e)),
    }
    share::catch_up(app, &home, &account);
    let app_data = home.join(USER_DATA);
    if !app_data.exists() {
        let real_app_data = real_user_data(&app.store().real_home);
        // Only the look, so a problem here must not keep the app from opening.
        let _ = share::copy_appearance(&home, &app.store().real_home, &app_data, &real_app_data);
    }
    // A running app would overwrite the change, and already has it.
    if !is_running(&home) {
        // Unreadable settings are left for the app itself to deal with.
        let _ = share::stop_updates(&app_data);
        // An old cache makes the first start slower at worst, so the app opens anyway.
        let _ = clear_old_caches(&binary, &app_data);
    }
    share_sign_in(&home).map_err(|e| Problem::with("storage", e))?;
    let mut child = start(&binary, &home, &env).map_err(|e| Problem::with("app_failed", e))?;
    hub::check(app, &account.id, home);
    // The app is open, so failing to remember that isn't worth an error.
    let _ = app.update(|data| {
        accounts::mark_used(data, &account.id);
        Ok(())
    });
    let (app, started) = (app.clone(), Instant::now());
    // Also collects the exit status, so no zombie process is left behind.
    std::thread::spawn(move || {
        let failed = child.wait().is_ok_and(|status| !status.success());
        if failed && started.elapsed() < STARTING {
            hub::stopped(&app, &account.id);
        }
    });
    Ok(())
}

fn start(
    binary: &Path,
    home: &Path,
    env: &[(&'static str, OsString)],
) -> io::Result<std::process::Child> {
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
    command.spawn()
}

/// Where the account's app writes what it does.
pub fn logs(home: &Path) -> Option<PathBuf> {
    let dir = if cfg!(target_os = "macos") {
        home.join("Library/Logs/Antigravity")
    } else {
        home.join(USER_DATA).join("logs")
    };
    dir.join("main.log").is_file().then_some(dir)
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
        process(&data).is_some()
    }
}

/// The app that has this data folder open.
#[cfg(unix)]
fn process(data: &Path) -> Option<i32> {
    // A link to "host-pid". It stays behind after a crash, and another program
    // may have that number by now, so the command line has to match as well.
    let target = fs::read_link(data.join("SingletonLock")).ok()?;
    let pid: i32 = target.to_str()?.rsplit('-').next()?.parse().ok()?;
    let ps = Command::new("ps")
        .args(["-ww", "-o", "command=", "-p", &pid.to_string()])
        .output()
        .ok()?;
    String::from_utf8_lossy(&ps.stdout)
        .contains(&format!("--user-data-dir={}", data.display()))
        .then_some(pid)
}

/// Asks the app to quit the way closing its last window does, so it can save.
#[cfg(unix)]
fn ask_to_quit(data: &Path) {
    if let Some(pid) = process(data) {
        // SAFETY: only sends a signal, to a process that was just identified.
        unsafe { libc::kill(pid, libc::SIGTERM) };
    }
}

/// Asks the app to quit the way closing its last window does, so it can save.
#[cfg(windows)]
fn ask_to_quit(data: &Path) {
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::Foundation::{HWND, LPARAM};
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        EnumWindows, FindWindowExW, GetWindowThreadProcessId, IsWindowVisible, PostMessageW,
        HWND_MESSAGE, WM_CLOSE,
    };

    unsafe extern "system" fn close(window: HWND, wanted: LPARAM) -> i32 {
        let mut pid = 0;
        // SAFETY: `window` comes from EnumWindows and `pid` outlives the call.
        unsafe {
            GetWindowThreadProcessId(window, &mut pid);
            if pid as LPARAM == wanted && IsWindowVisible(window) != 0 {
                PostMessageW(window, WM_CLOSE, 0, 0);
            }
        }
        1
    }

    // Chromium names a hidden window after its data folder, which is also how it
    // finds an instance that is already open.
    let class: Vec<u16> = "Chrome_MessageWindow\0".encode_utf16().collect();
    let title: Vec<u16> = data.as_os_str().encode_wide().chain([0]).collect();
    let mut pid = 0;
    // SAFETY: both names end with a null and outlive the calls.
    unsafe {
        let found = FindWindowExW(
            HWND_MESSAGE,
            std::ptr::null_mut(),
            class.as_ptr(),
            title.as_ptr(),
        );
        if found.is_null() {
            return;
        }
        GetWindowThreadProcessId(found, &mut pid);
        EnumWindows(Some(close), pid as LPARAM);
    }
}

/// Closes the account's window and waits until its app is gone.
pub async fn close(app: &Core, account_id: &str) -> Result<()> {
    accounts::find(app, account_id)?;
    let home = app.store().account_home(account_id);
    ask_to_quit(&home.join(USER_DATA));
    for _ in 0..40 {
        if !is_running(&home) {
            look_for_windows(app);
            return Ok(());
        }
        tokio::time::sleep(Duration::from_millis(250)).await;
    }
    // It may be asking something, or be set to stay in the background.
    Err(Problem::new("app_still_open"))
}

/// Finds out which accounts have their window open, also when it was opened
/// before this program started or closed without it.
pub fn look_for_windows(app: &Core) {
    let store = app.store();
    let ids: Vec<String> = store.data().accounts.iter().map(|a| a.id.clone()).collect();
    let now: HashSet<String> = ids
        .into_iter()
        .filter(|id| is_running(&store.account_home(id)))
        .collect();
    let before = std::mem::replace(&mut *store.running.lock().unwrap(), now.clone());
    if before == now {
        return;
    }
    let mut unchecked = Vec::new();
    {
        let mut known = store.app_accounts.lock().unwrap();
        for id in before.difference(&now) {
            if known.get(id) != Some(&AppAccount::Stopped) {
                known.remove(id);
            }
        }
        unchecked.extend(now.iter().filter(|id| !known.contains_key(*id)).cloned());
    }
    app.publish();
    for id in unchecked {
        hub::check(app, &id, store.account_home(&id));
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
