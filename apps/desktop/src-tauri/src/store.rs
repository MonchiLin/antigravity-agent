//! Connects the store with the window and the tray, and keeps what only they need.

use std::sync::atomic::{AtomicBool, AtomicU64};
use std::sync::Mutex;

use tauri::{AppHandle, Emitter, Manager};
use tokio::sync::Notify;

use antigravity_agent_core::core::{Core, Goal, Host};
use antigravity_agent_core::store::Store;
use tauri_plugin_opener::OpenerExt;

use crate::model::{Data, Result, Snapshot};
use crate::{notify, tray, window};

#[derive(Default)]
pub struct Shell {
    /// Kept open, because on Linux it hands out the copied text itself.
    pub clipboard: Mutex<Option<arboard::Clipboard>>,
    /// Counts how often the window was shown or hidden, to tell whether it still
    /// is as it was.
    pub hides: AtomicU64,
    pub dialog_open: AtomicBool,
    /// The user has just turned to the app, so numbers that are due are looked up now.
    pub looked: Notify,
    /// Where a click on a notification leads, until the window has read it.
    pub goal: Mutex<Option<Goal>>,
    /// The colour of the dot on the tray icon, and the text for the pointer.
    pub tray_mark: Mutex<Option<(Option<[u8; 3]>, String)>>,
    /// What is written next to the tray icon.
    #[cfg(target_os = "macos")]
    pub tray_text: Mutex<Option<String>>,
    /// What the tray menu shows now.
    pub tray_menu: Mutex<Vec<tray::Entry>>,
}

struct Window(AppHandle);

impl Host for Window {
    fn notify(&self, title: String, body: String, goal: Goal) {
        notify::show(&self.0, title, body, goal);
    }

    fn open_page(&self, url: &str) -> std::result::Result<(), String> {
        self.0
            .opener()
            .open_url(url, None::<&str>)
            .map_err(|e| e.to_string())
    }

    fn engine(&self) -> String {
        tauri::webview_version().unwrap_or_else(|_| "unknown".into())
    }

    fn in_sight(&self) -> bool {
        window::in_sight(&self.0)
    }
}

/// Has the windows and the tray follow the store from now on.
pub fn connect(app: &AppHandle, store: Store) {
    let handle = app.clone();
    store.on_change(move || {
        let _ = handle.emit("state", snapshot(&handle));
        tray::rebuild(&handle);
    });
    let runtime = tauri::async_runtime::handle().inner().clone();
    app.manage(Shell::default());
    app.manage(Core::new(store, Window(app.clone()), runtime));
}

/// What everything without a window works with.
pub fn core(app: &AppHandle) -> &Core {
    app.state::<Core>().inner()
}

pub fn store(app: &AppHandle) -> &Store {
    core(app).store()
}

pub fn shell(app: &AppHandle) -> &Shell {
    app.state::<Shell>().inner()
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
