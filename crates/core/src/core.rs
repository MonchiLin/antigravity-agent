//! The handle that accounts, quota checks, switching and tasks work with: the store, and
//! the few things only the program around it can do.

use std::future::Future;
use std::sync::Arc;

use serde::Serialize;
use tokio::runtime::Handle;

use crate::model::{Data, Result};
use crate::store::Store;

/// What the program with the window does for the core.
pub trait Host: Send + Sync {
    /// Shows a notification of the system. Clicking it leads to the goal.
    fn notify(&self, title: String, body: String, goal: Goal);
    /// Opens a page in the user's browser. The reason if that fails.
    fn open_page(&self, url: &str) -> std::result::Result<(), String>;
    /// The version of the engine that draws the window.
    fn engine(&self) -> String;
    /// Whether the user can see the numbers right now.
    fn in_sight(&self) -> bool;
}

/// What a notification is about.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(
    rename_all = "camelCase",
    rename_all_fields = "camelCase",
    tag = "kind"
)]
pub enum Goal {
    /// The conversation in which agy waits or has finished.
    Task {
        account_id: String,
        id: String,
    },
    Account {
        id: String,
    },
    Project {
        id: String,
    },
}

#[derive(Clone)]
pub struct Core {
    store: Arc<Store>,
    host: Arc<dyn Host>,
    runtime: Handle,
}

impl Core {
    pub fn new(store: Store, host: impl Host + 'static, runtime: Handle) -> Self {
        Self {
            store: Arc::new(store),
            host: Arc::new(host),
            runtime,
        }
    }

    pub fn store(&self) -> &Store {
        &self.store
    }

    pub fn host(&self) -> &dyn Host {
        &*self.host
    }

    /// Goes on with something in the background. Works on every thread, also on those of
    /// the window, where tokio by itself would panic.
    pub fn spawn(&self, work: impl Future<Output = ()> + Send + 'static) {
        self.runtime.spawn(work);
    }

    /// Tells the windows and the tray that something changed.
    pub fn publish(&self) {
        self.store.publish();
    }

    /// Change the saved data, write it to disk, then publish it.
    pub fn update<T>(&self, edit: impl FnOnce(&mut Data) -> Result<T>) -> Result<T> {
        self.store.update(edit)
    }
}
