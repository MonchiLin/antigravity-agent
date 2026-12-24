//! Connects the store with the window and the tray, and keeps what only they need.

use std::sync::atomic::{AtomicBool, AtomicU64};
use std::sync::Mutex;

use tauri::{AppHandle, Emitter, Manager};

pub use antigravity_agent_core::store::Store;

use crate::model::{Data, Result, Snapshot};
use crate::signin::Session;
use crate::tray;

#[derive(Default)]
pub struct Shell {
    pub sign_in: tokio::sync::Mutex<Option<Session>>,
    /// Google's page for the problem that ended the last sign-in.
    pub sign_in_link: Mutex<Option<String>>,
    /// Kept open, because on Linux it hands out the copied text itself.
    pub clipboard: Mutex<Option<arboard::Clipboard>>,
    /// Counts how often the window was shown or hidden, to tell whether it still
    /// is as it was.
    pub hides: AtomicU64,
    pub dialog_open: AtomicBool,
    /// The colour of the dot on the tray icon, and the text for the pointer.
    pub tray_mark: Mutex<Option<(Option<[u8; 3]>, String)>>,
    /// What the tray menu shows now.
    pub tray_menu: Mutex<Vec<tray::Entry>>,
}

/// Has the windows and the tray follow the store from now on.
pub fn connect(app: &AppHandle, store: Store) {
    let handle = app.clone();
    store.on_change(move || {
        let _ = handle.emit("state", snapshot(&handle));
        tray::rebuild(&handle);
    });
    app.manage(Shell::default());
    app.manage(store);
}

pub fn store(app: &AppHandle) -> tauri::State<'_, Store> {
    app.state::<Store>()
}

pub fn shell(app: &AppHandle) -> tauri::State<'_, Shell> {
    app.state::<Shell>()
}

pub fn snapshot(app: &AppHandle) -> Snapshot {
    store(app).snapshot()
}

/// Tell the windows and the tray that something changed.
pub fn publish(app: &AppHandle) {
    store(app).publish();
}

/// Change the saved data, write it to disk, then publish it.
pub fn update<T>(app: &AppHandle, edit: impl FnOnce(&mut Data) -> Result<T>) -> Result<T> {
    store(app).update(edit)
}
