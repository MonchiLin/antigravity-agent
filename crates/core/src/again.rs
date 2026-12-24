//! Remembers which conversations are open in terminals, to offer them again after the
//! computer or this app ended without the user closing them. Only which conversation of
//! which account it was is saved, never what is in it.

use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::Path;
use std::time::{Duration, Instant};

use rusqlite::OptionalExtension;
use serde::{Deserialize, Serialize};

use crate::search::folder;
use crate::store::Store;
use crate::talks::{self, Place};
use crate::{switch, tasks};

const FILE: &str = "open.json";
/// When the computer shuts down, the terminals end some time before this app does. One
/// that has been closed for longer was closed by the user.
const CLOSED: Duration = Duration::from_secs(60);

/// A conversation, by account.
#[derive(Debug, Clone, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Which {
    pub account_id: String,
    pub id: String,
}

/// One that can be opened again.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Again {
    #[serde(flatten)]
    pub which: Which,
    pub title: String,
    pub folder: String,
}

#[derive(Default)]
pub struct Record {
    /// Those in a terminal, with the time they were last seen there.
    open: HashMap<Which, Instant>,
    offered: Vec<Again>,
    /// What the file has. Nothing until it was read.
    saved: Option<Vec<Which>>,
}

impl Record {
    pub fn offered(&self) -> Vec<Again> {
        self.offered.clone()
    }

    fn all(&self) -> Vec<Which> {
        let offered = self.offered.iter().map(|again| &again.which);
        let all: HashSet<&Which> = self.open.keys().chain(offered).collect();
        let mut all: Vec<Which> = all.into_iter().cloned().collect();
        all.sort();
        all
    }
}

/// Keeps the record up to date. `working` are those agy is at work on in a terminal. Tells
/// whether what is offered has changed.
pub fn follow(store: &Store, working: Vec<Which>) -> bool {
    let known: HashSet<String> = store.data().accounts.iter().map(|a| a.id.clone()).collect();
    let is_open = |which: &Which| {
        let data = store.account_home(&which.account_id).join(switch::DATA);
        talks::is_open(&data, &which.id)
    };
    let mut record = store.again.lock().unwrap();
    let before = record.offered.clone();
    if record.saved.is_none() {
        let saved = read(&store.root);
        for which in &saved {
            if !known.contains(&which.account_id) {
                continue;
            }
            // The terminals may have outlived this app.
            if is_open(which) {
                record.open.insert(which.clone(), Instant::now());
            } else if let Some(again) = find(store, which) {
                record.offered.push(again);
            }
        }
        record.saved = Some(saved);
    }
    for which in working {
        record.open.insert(which, Instant::now());
    }
    record.open.retain(|which, seen| {
        // Asked only about those that were open, so agy never finds its lock taken.
        if is_open(which) {
            *seen = Instant::now();
        }
        known.contains(&which.account_id) && seen.elapsed() < CLOSED
    });
    let Record { open, offered, .. } = &mut *record;
    offered.retain(|again| {
        known.contains(&again.which.account_id) && !open.contains_key(&again.which)
    });
    save(&store.root, &mut record);
    record.offered != before
}

/// It was opened from here, so it counts as open even before agy works on it.
pub fn opened(store: &Store, which: Which) {
    let mut record = store.again.lock().unwrap();
    record.offered.retain(|again| again.which != which);
    record.open.insert(which, Instant::now());
    save(&store.root, &mut record);
}

/// The user doesn't want these any more.
pub fn dismiss(store: &Store) {
    let mut record = store.again.lock().unwrap();
    record.offered.clear();
    save(&store.root, &mut record);
}

/// The user ends this app, so nobody sees any more which terminals the user closes.
pub fn quit(store: &Store) {
    let mut record = store.again.lock().unwrap();
    record.open.clear();
    save(&store.root, &mut record);
}

/// Its title and folder, unless one of the files it needs is gone.
fn find(store: &Store, which: &Which) -> Option<Again> {
    let home = store.account_home(&which.account_id);
    // It becomes part of a path.
    uuid::Uuid::parse_str(&which.id).ok()?;
    if !switch::file(&home, &which.id).is_file() {
        return None;
    }
    let data = home.join(Place::Terminal.data());
    let db = tasks::open(&data.join("conversation_summaries.db")).ok()?;
    let (title, folders) = db
        .query_row(
            "select coalesce(nullif(title, ''), preview), workspace_uris
             from conversation_summaries where conversation_id = ?1",
            [&which.id],
            |row| {
                Ok((
                    row.get::<_, Option<String>>(0)?,
                    row.get::<_, Option<String>>(1)?,
                ))
            },
        )
        .optional()
        .ok()??;
    let folder = folder(&folders.unwrap_or_default()).filter(|f| Path::new(f).is_dir())?;
    Some(Again {
        which: which.clone(),
        title: title.unwrap_or_default(),
        folder,
    })
}

fn read(root: &Path) -> Vec<Which> {
    fs::read(root.join(FILE))
        .ok()
        .and_then(|text| serde_json::from_slice(&text).ok())
        .unwrap_or_default()
}

/// Only when something changed. Without it nothing is offered, so a failure isn't told.
fn save(root: &Path, record: &mut Record) {
    let all = record.all();
    if record.saved.as_ref() == Some(&all) {
        return;
    }
    let part = root.join("open.json.tmp");
    let written = serde_json::to_vec(&all)
        .map_err(std::io::Error::other)
        .and_then(|text| fs::write(&part, text))
        .and_then(|()| fs::rename(&part, root.join(FILE)));
    if written.is_ok() {
        record.saved = Some(all);
    }
}
