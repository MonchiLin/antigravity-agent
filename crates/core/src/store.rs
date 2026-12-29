//! The saved data and what is known at the moment. Tells whoever listens after each
//! change, and knows nothing about windows.

use std::collections::{HashMap, HashSet};
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, MutexGuard};

use crate::model::{now, AgyInfo, AppAccount, Data, Problem, Recovery, Result, Snapshot};
use crate::signin::Session;
use crate::tasks::Task;
use crate::{accounts, again, agy, desktop, remote, switch, terminals};

/// Marks a home created for a sign-in that has not finished yet.
const PENDING: &str = ".pending-sign-in";
const STATE: &str = "state.json";
/// The version before the current one.
const BACKUP: &str = "state.backup.json";

type Listener = Arc<dyn Fn() + Send + Sync>;

pub struct Store {
    pub root: PathBuf,
    pub real_home: PathBuf,
    data: Mutex<Data>,
    listener: Mutex<Option<Listener>>,
    pub agy: Mutex<Option<AgyInfo>>,
    /// Whether this agy answers when it can't start other programs, once that was tried.
    pub agy_alone: Mutex<Option<bool>>,
    /// The newest version Google has published, once it is known.
    pub newest_agy: Mutex<Option<String>>,
    /// Looking for agy, which can take a while the first time it runs.
    pub detecting: AtomicBool,
    /// Google's installer or `agy update` is running.
    pub installing: AtomicBool,
    pub refreshing: Mutex<HashSet<String>>,
    pub attempts: Mutex<HashMap<String, u64>>,
    pub plan_checks: Mutex<HashMap<String, u64>>,
    /// Whose the sign-in of each account is, as agy said. Kept with the state of its files,
    /// because agy is only asked again after they have changed.
    pub signed_in: Mutex<HashMap<String, (accounts::SignIn, String)>>,
    pub app_accounts: Mutex<HashMap<String, AppAccount>>,
    /// Accounts whose desktop app is open.
    pub running: Mutex<HashSet<String>>,
    pub sign_in: tokio::sync::Mutex<Option<Session>>,
    /// The proxy of each account that is being added. It isn't written down before the
    /// account is there, because it can hold a password.
    pub new_proxies: Mutex<HashMap<String, String>>,
    /// Google's page for the problem that ended the last sign-in.
    pub sign_in_link: Mutex<Option<String>>,
    /// Projects whose folder isn't there at the moment.
    pub missing: Mutex<HashSet<String>>,
    /// A problem from outside the window that the user hasn't seen yet.
    pub unexplained: Mutex<Option<Problem>>,
    /// What agy works on, and what has ended lately.
    pub tasks: Mutex<Vec<Task>>,
    /// Conversations in terminals, and those that can be opened again.
    pub again: Mutex<again::Record>,
    /// Conversations that stay with their account, because the one they would move to went on
    /// with them, too. The user was told.
    pub stays: Mutex<HashSet<again::Which>>,
    /// Why the computer can't be kept from falling asleep.
    pub awake: Mutex<Option<Problem>>,
    /// Set when the saved data was damaged, until the user has seen it.
    pub recovery: Mutex<Option<Recovery>>,
}

impl Store {
    pub fn open(root: PathBuf, real_home: PathBuf) -> std::io::Result<Self> {
        fs::create_dir_all(root.join("accounts"))?;
        let (data, recovery) = load(&root)?;
        let store = Self {
            root,
            real_home,
            data: Mutex::new(data),
            listener: Mutex::default(),
            tasks: Mutex::default(),
            again: Mutex::default(),
            stays: Mutex::default(),
            awake: Mutex::default(),
            agy: Mutex::default(),
            agy_alone: Mutex::default(),
            newest_agy: Mutex::default(),
            installing: AtomicBool::default(),
            detecting: AtomicBool::default(),
            refreshing: Mutex::default(),
            attempts: Mutex::default(),
            plan_checks: Mutex::default(),
            signed_in: Mutex::default(),
            new_proxies: Mutex::default(),
            app_accounts: Mutex::default(),
            running: Mutex::default(),
            sign_in: tokio::sync::Mutex::default(),
            sign_in_link: Mutex::default(),
            missing: Mutex::default(),
            unexplained: Mutex::default(),
            recovery: Mutex::new(recovery),
        };
        if recovery == Some(Recovery::Restored) {
            // A failure shows up again with the next change.
            let _ = store.save(&store.data());
        }
        store.remove_abandoned_homes();
        Ok(store)
    }

    pub fn data(&self) -> MutexGuard<'_, Data> {
        self.data.lock().unwrap_or_else(|e| e.into_inner())
    }

    pub fn account_home(&self, id: &str) -> PathBuf {
        self.root.join("accounts").join(id)
    }

    pub fn create_home(&self, id: &str) -> Result<()> {
        create_private_dir(&self.account_home(id)).map_err(|e| Problem::with("storage", e))
    }

    pub fn create_pending_home(&self, id: &str, proxy: &str) -> Result<PathBuf> {
        let home = self.account_home(id);
        create_private_dir(&home)
            .and_then(|()| fs::write(home.join(PENDING), ""))
            .map_err(|e| Problem::with("storage", e))?;
        let mut proxies = self.new_proxies.lock().unwrap();
        proxies.insert(id.to_owned(), proxy.to_owned());
        Ok(home)
    }

    pub fn confirm_home(&self, id: &str) {
        self.new_proxies.lock().unwrap().remove(id);
        let _ = fs::remove_file(self.account_home(id).join(PENDING));
    }

    /// Only touches homes that still carry the pending marker.
    pub fn discard_pending_home(&self, id: &str) {
        self.new_proxies.lock().unwrap().remove(id);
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
            let mut file = fs::File::create(&next)?;
            file.write_all(&serde_json::to_vec_pretty(data)?)?;
            // Otherwise a power cut can leave an empty file under the final name.
            file.sync_all()?;
            drop(file);
            let current = self.root.join(STATE);
            match fs::rename(&current, self.root.join(BACKUP)) {
                Err(e) if e.kind() != std::io::ErrorKind::NotFound => return Err(e),
                _ => {}
            }
            fs::rename(&next, current)
        };
        write().map_err(|e| Problem::with("storage", e))
    }

    /// Has this called after every change.
    pub fn on_change(&self, listener: impl Fn() + Send + Sync + 'static) {
        *self.listener.lock().unwrap() = Some(Arc::new(listener));
    }

    /// Tells whoever listens that something changed.
    pub fn publish(&self) {
        // Not kept locked, because the listener looks at the store.
        let listener = self.listener.lock().unwrap().clone();
        if let Some(listener) = listener {
            listener();
        }
    }

    /// Change the saved data, write it to disk, then publish it. Nothing changes in
    /// memory when `edit` or the write fails.
    pub fn update<T>(&self, edit: impl FnOnce(&mut Data) -> Result<T>) -> Result<T> {
        let value = {
            let mut data = self.data();
            let mut next = data.clone();
            let value = edit(&mut next)?;
            next.version = 1;
            self.save(&next)?;
            *data = next;
            value
        };
        self.publish();
        Ok(value)
    }

    /// Everything the interface shows.
    pub fn snapshot(&self) -> Snapshot {
        let store = self;
        let data = store.data().clone();
        let agy = store.agy.lock().unwrap().clone();
        let app_accounts = store.app_accounts.lock().unwrap().clone();
        let unexplained = store.unexplained.lock().unwrap().clone();
        let recovery = *store.recovery.lock().unwrap();
        let running = store.running.lock().unwrap().iter().cloned().collect();
        let expected = data
            .projects
            .iter()
            .filter_map(|p| {
                let account = accounts::for_folder(&data, &p.path)?;
                (p.account_id.as_ref() != Some(&account.id))
                    .then(|| (p.id.clone(), account.id.clone()))
            })
            .collect();
        let has_browser = agy
            .as_ref()
            .is_some_and(|agy| agy::has_browser(&agy.version));
        let newest = store.newest_agy.lock().unwrap().clone();
        let newer_agy = agy
            .as_ref()
            .and_then(|agy| agy::newer(&agy.version, newest.as_deref()));
        let missing = store.missing.lock().unwrap().iter().cloned().collect();
        let refreshing = store.refreshing.lock().unwrap().iter().cloned().collect();
        let tasks = store.tasks.lock().unwrap().clone();
        let again = store.again.lock().unwrap().offered();
        let awake = store.awake.lock().unwrap().clone();
        let app = desktop::find(data.settings.app_path.as_deref(), &store.real_home)
            .map(|path| path.to_string_lossy().into_owned());
        Snapshot {
            unexplained,
            again,
            awake,
            tasks,
            missing,
            has_browser,
            newer_agy,
            expected,
            recovery,
            suggestions: switch::suggestions(&data),
            resumable: switch::resumable(store, &data),
            accounts: data.accounts,
            projects: data.projects,
            settings: data.settings,
            switches: data.switches,
            pinned_talks: data.pinned_talks,
            away: data.away,
            talk_tags: data.talk_tags,
            messages: data.messages,
            unread_tasks: data.unread_tasks,
            agy,
            app,
            terminals: terminals::terminals(),
            refreshing,
            detecting: store.detecting.load(Ordering::SeqCst),
            installing: store.installing.load(Ordering::SeqCst),
            app_accounts,
            running,
        }
    }

    /// Looks which project folders are gone. On its own thread, because a network
    /// drive that doesn't answer can take a long time.
    pub fn look_for_folders(&self) {
        let projects = self.data().projects.clone();
        let gone: HashSet<String> = projects
            .into_iter()
            // Looking would connect to the other computer, or start WSL and keep it running.
            .filter(|project| remote::place(&project.path).is_none())
            .filter(|project| !Path::new(&project.path).is_dir())
            .map(|project| project.id)
            .collect();
        let before = std::mem::replace(&mut *self.missing.lock().unwrap(), gone.clone());
        if before != gone {
            self.publish();
        }
    }
}

/// Reads the saved data, or the version before it when that is damaged.
fn load(root: &Path) -> std::io::Result<(Data, Option<Recovery>)> {
    let read = |name: &str| match fs::read(root.join(name)) {
        Ok(bytes) => Ok(Some(serde_json::from_slice::<Data>(&bytes).ok())),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(e),
    };
    let current = read(STATE)?;
    if let Some(Some(data)) = current {
        return Ok((data, None));
    }
    if current.is_some() {
        // Kept, so that accounts can still be recovered by hand.
        let _ = fs::rename(
            root.join(STATE),
            root.join(format!("state.unreadable-{}.json", now())),
        );
    }
    match read(BACKUP)? {
        Some(Some(data)) => Ok((data, Some(Recovery::Restored))),
        None if current.is_none() => Ok((Data::default(), None)),
        _ => Ok((Data::default(), Some(Recovery::Lost))),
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
