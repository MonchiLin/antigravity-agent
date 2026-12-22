use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Mutex, MutexGuard};

use tauri::{AppHandle, Emitter, Manager};

use crate::hub::AppAccount;
use crate::model::{AgyInfo, Data, Problem, Result, Snapshot};
use crate::signin::Session;
use crate::{desktop, launch, switch, tray};

/// Marks a home created for a sign-in that has not finished yet.
const PENDING: &str = ".pending-sign-in";

pub struct Store {
    root: PathBuf,
    pub real_home: PathBuf,
    data: Mutex<Data>,
    pub agy: Mutex<Option<AgyInfo>>,
    /// Google's installer or `agy update` is running.
    pub installing: AtomicBool,
    pub refreshing: Mutex<HashSet<String>>,
    pub attempts: Mutex<HashMap<String, u64>>,
    pub plan_checks: Mutex<HashMap<String, u64>>,
    pub app_accounts: Mutex<HashMap<String, AppAccount>>,
    /// Accounts whose desktop app is open.
    pub running: Mutex<HashSet<String>>,
    pub sign_in: tokio::sync::Mutex<Option<Session>>,
    /// Google's page for the problem that ended the last sign-in.
    pub sign_in_link: Mutex<Option<String>>,
}

impl Store {
    pub fn open(root: PathBuf, real_home: PathBuf) -> std::io::Result<Self> {
        fs::create_dir_all(root.join("accounts"))?;
        let file = root.join("state.json");
        let data = match fs::read(&file) {
            Ok(bytes) => serde_json::from_slice(&bytes).unwrap_or_else(|_| {
                // Keep the unreadable file so accounts can be recovered by hand.
                let _ = fs::rename(&file, root.join("state.unreadable.json"));
                Data::default()
            }),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Data::default(),
            Err(e) => return Err(e),
        };
        let store = Self {
            root,
            real_home,
            data: Mutex::new(data),
            agy: Mutex::default(),
            installing: AtomicBool::default(),
            refreshing: Mutex::default(),
            attempts: Mutex::default(),
            plan_checks: Mutex::default(),
            app_accounts: Mutex::default(),
            running: Mutex::default(),
            sign_in: tokio::sync::Mutex::default(),
            sign_in_link: Mutex::default(),
        };
        store.remove_abandoned_homes();
        Ok(store)
    }

    pub fn data(&self) -> MutexGuard<'_, Data> {
        self.data.lock().unwrap_or_else(|e| e.into_inner())
    }

    pub fn account_home(&self, id: &str) -> PathBuf {
        self.root.join("accounts").join(id)
    }

    pub fn create_pending_home(&self, id: &str) -> Result<PathBuf> {
        let home = self.account_home(id);
        create_private_dir(&home)
            .and_then(|()| fs::write(home.join(PENDING), ""))
            .map_err(|e| Problem::with("storage", e))?;
        Ok(home)
    }

    pub fn confirm_home(&self, id: &str) {
        let _ = fs::remove_file(self.account_home(id).join(PENDING));
    }

    /// Only touches homes that still carry the pending marker.
    pub fn discard_pending_home(&self, id: &str) {
        let home = self.account_home(id);
        if home.join(PENDING).is_file() {
            let _ = fs::remove_dir_all(home);
        }
    }

    fn remove_abandoned_homes(&self) {
        let Ok(entries) = fs::read_dir(self.root.join("accounts")) else {
            return;
        };
        for entry in entries.flatten() {
            if let Some(id) = entry.file_name().to_str() {
                self.discard_pending_home(id);
            }
        }
    }

    fn save(&self, data: &Data) -> Result<()> {
        let write = || -> std::io::Result<()> {
            let next = self.root.join("state.json.tmp");
            fs::write(&next, serde_json::to_vec_pretty(data)?)?;
            fs::rename(&next, self.root.join("state.json"))
        };
        write().map_err(|e| Problem::with("storage", e))
    }
}

fn create_private_dir(path: &Path) -> std::io::Result<()> {
    fs::create_dir_all(path)?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        fs::set_permissions(path, fs::Permissions::from_mode(0o700))?;
    }
    Ok(())
}

pub fn store(app: &AppHandle) -> tauri::State<'_, Store> {
    app.state::<Store>()
}

pub fn snapshot(app: &AppHandle) -> Snapshot {
    let store = store(app);
    let data = store.data().clone();
    let agy = store.agy.lock().unwrap().clone();
    let app_accounts = store.app_accounts.lock().unwrap().clone();
    let running = store.running.lock().unwrap().iter().cloned().collect();
    let refreshing = store.refreshing.lock().unwrap().iter().cloned().collect();
    let app = desktop::find(data.settings.app_path.as_deref(), &store.real_home)
        .map(|path| path.to_string_lossy().into_owned());
    Snapshot {
        suggestions: switch::suggestions(&data),
        accounts: data.accounts,
        projects: data.projects,
        settings: data.settings,
        agy,
        app,
        terminals: launch::terminals(),
        refreshing,
        installing: store.installing.load(Ordering::SeqCst),
        app_accounts,
        running,
    }
}

/// Tell the window and the tray that something changed.
pub fn publish(app: &AppHandle) {
    let _ = app.emit("state", snapshot(app));
    tray::rebuild(app);
}

/// Change the saved data, write it to disk, then publish it. Nothing changes in
/// memory when `edit` or the write fails.
pub fn update<T>(app: &AppHandle, edit: impl FnOnce(&mut Data) -> Result<T>) -> Result<T> {
    let value = {
        let store = store(app);
        let mut data = store.data();
        let mut next = data.clone();
        let value = edit(&mut next)?;
        next.version = 1;
        store.save(&next)?;
        *data = next;
        value
    };
    publish(app);
    Ok(value)
}
