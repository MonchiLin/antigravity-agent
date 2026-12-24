//! First messages the user saved, to begin conversations with. They are only put into the
//! field of a dialog and never sent by themselves.

use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::model::{Data, Problem, Result};

const MOST: usize = 200;
const LONGEST: usize = 6000;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Message {
    pub id: String,
    pub name: String,
    pub text: String,
    /// Only for this project. Without one it is for all.
    #[serde(default)]
    pub project_id: Option<String>,
}

/// Adds a message, or changes the one with this id. They are sorted by name.
pub fn save(
    data: &mut Data,
    id: Option<String>,
    name: &str,
    text: &str,
    project_id: Option<String>,
) -> Result<String> {
    let name: String = name.trim().chars().take(80).collect();
    let text = text.trim();
    if name.is_empty() {
        return Err(Problem::new("message_name"));
    }
    if text.is_empty() {
        return Err(Problem::new("message_empty"));
    }
    if text.chars().count() > LONGEST {
        return Err(Problem::with("message_long", LONGEST));
    }
    let same = |m: &Message| {
        Some(&m.id) != id.as_ref()
            && m.project_id == project_id
            && m.name.to_lowercase() == name.to_lowercase()
    };
    if data.messages.iter().any(same) {
        return Err(Problem::with("message_taken", &name));
    }
    let message = Message {
        id: id.clone().unwrap_or_else(|| Uuid::new_v4().to_string()),
        name,
        text: text.to_owned(),
        project_id,
    };
    let id = message.id.clone();
    if data.messages.len() >= MOST {
        // Kept until then, because removing a project can be undone.
        let Data {
            messages, projects, ..
        } = data;
        messages.retain(|m| {
            let there = |id: &String| projects.iter().any(|p| p.id == *id);
            m.project_id.as_ref().is_none_or(there)
        });
    }
    let full = data.messages.len() >= MOST;
    match data.messages.iter_mut().find(|m| m.id == id) {
        Some(known) => *known = message,
        None if full => return Err(Problem::with("message_many", MOST)),
        None => data.messages.push(message),
    }
    data.messages.sort_by_key(|m| m.name.to_lowercase());
    Ok(id)
}

pub fn remove(data: &mut Data, id: &str) {
    data.messages.retain(|m| m.id != id);
}
