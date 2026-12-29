//! Saves names, projects and settings to a file, and adds them back on another
//! computer. Everything that goes into the file is listed here one by one, so
//! nothing private gets in when the saved data changes. Sign-ins never do.

use std::fs;
use std::path::Path;

use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::accounts;
use crate::core::Core;
use crate::messages;
use crate::model::{
    AccountLayout, AccountOrder, Effort, Model, PermissionMode, PlanPrice, Problem, Project,
    ProjectOrder, ResetDisplay, Result, Theme,
};
use crate::switch::plain;

const KIND: &str = "antigravity-agent-backup";
const VERSION: u32 = 1;
/// Far more than names and projects need.
const LARGEST: u64 = 5 * 1024 * 1024;

/// A file can be from before a part was added, which is empty then.
#[derive(Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
struct Backup {
    kind: String,
    version: u32,
    accounts: Vec<AccountCopy>,
    projects: Vec<ProjectCopy>,
    messages: Vec<MessageCopy>,
    settings: SettingsCopy,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
struct AccountCopy {
    /// Only links the projects in this file to it.
    id: String,
    name: String,
    note: String,
    tags: Vec<String>,
    color: u8,
    share_dev_config: bool,
    folders: Vec<String>,
    paused: bool,
    price: Option<PlanPrice>,
}

impl Default for AccountCopy {
    fn default() -> Self {
        Self {
            id: String::new(),
            name: String::new(),
            note: String::new(),
            tags: Vec::new(),
            color: 0,
            share_dev_config: true,
            folders: Vec::new(),
            paused: false,
            price: None,
        }
    }
}

#[derive(Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
struct ProjectCopy {
    name: String,
    path: String,
    account_id: Option<String>,
    pinned: bool,
    tags: Vec<String>,
    model: Option<Model>,
    mode: Option<PermissionMode>,
    effort: Option<Effort>,
    compact_at: Option<u8>,
    sandbox: bool,
}

#[derive(Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
struct MessageCopy {
    name: String,
    text: String,
    /// The folder of the project it is for.
    project: Option<String>,
}

/// Left out are paths and keys that belong to one computer, and switching accounts
/// by itself, whose risk has to be accepted anew.
#[derive(Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
struct SettingsCopy {
    language: Option<String>,
    close_to_tray: Option<bool>,
    mini_window: Option<bool>,
    home_layout: Option<Vec<(String, bool)>>,
    account_order: Option<AccountOrder>,
    account_layout: Option<AccountLayout>,
    reset_display: Option<ResetDisplay>,
    project_order: Option<ProjectOrder>,
    theme: Option<Theme>,
    zoom: Option<u32>,
    hidden_models: Option<Vec<String>>,
    check_updates: Option<bool>,
    usage_everywhere: Option<bool>,
    yuan: Option<bool>,
    quota_alerts: Option<bool>,
    alert_levels: Option<[u8; 2]>,
    credits_alerts: Option<bool>,
    credits_alert_threshold: Option<u32>,
    account_alerts: Option<bool>,
    task_alerts: Option<bool>,
    stay_awake: Option<bool>,
    refresh_minutes: Option<u64>,
}

/// What came back from a file.
#[derive(Debug, Serialize)]
pub struct Restored {
    accounts: usize,
    projects: usize,
}

pub fn save(app: &Core, path: &Path) -> Result<()> {
    let data = app.store().data().clone();
    let settings = data.settings;
    let paths: std::collections::HashMap<String, String> = data
        .projects
        .iter()
        .map(|p| (p.id.clone(), p.path.clone()))
        .collect();
    let backup = Backup {
        kind: KIND.into(),
        version: VERSION,
        accounts: data
            .accounts
            .into_iter()
            .map(|a| AccountCopy {
                id: a.id,
                name: a.name,
                note: a.note,
                tags: a.tags,
                color: a.color,
                share_dev_config: a.share_dev_config,
                folders: a.folders,
                paused: a.paused,
                price: a.price,
            })
            .collect(),
        projects: data
            .projects
            .into_iter()
            .map(|p| ProjectCopy {
                name: p.name,
                path: p.path,
                account_id: p.account_id,
                pinned: p.pinned,
                tags: p.tags,
                model: p.model,
                mode: p.mode,
                effort: p.effort,
                compact_at: p.compact_at,
                sandbox: p.sandbox,
            })
            .collect(),
        messages: data
            .messages
            .into_iter()
            .map(|m| MessageCopy {
                project: m.project_id.and_then(|id| paths.get(&id).cloned()),
                name: m.name,
                text: m.text,
            })
            .collect(),
        settings: SettingsCopy {
            language: settings.language,
            close_to_tray: Some(settings.close_to_tray),
            mini_window: Some(settings.mini_window),
            home_layout: Some(settings.home_layout),
            account_order: Some(settings.account_order),
            account_layout: Some(settings.account_layout),
            reset_display: Some(settings.reset_display),
            project_order: Some(settings.project_order),
            theme: Some(settings.theme),
            zoom: Some(settings.zoom),
            hidden_models: Some(settings.hidden_models),
            check_updates: Some(settings.check_updates),
            usage_everywhere: Some(settings.usage_everywhere),
            yuan: Some(settings.yuan),
            quota_alerts: Some(settings.quota_alerts),
            alert_levels: Some(settings.alert_levels),
            credits_alerts: Some(settings.credits_alerts),
            credits_alert_threshold: Some(settings.credits_alert_threshold),
            account_alerts: Some(settings.account_alerts),
            task_alerts: Some(settings.task_alerts),
            stay_awake: Some(settings.stay_awake),
            refresh_minutes: Some(settings.refresh_minutes),
        },
    };
    let text = serde_json::to_vec_pretty(&backup).map_err(|e| Problem::with("backup_failed", e))?;
    fs::write(path, text).map_err(|e| Problem::with("backup_failed", e))
}

/// Adds what is missing. Accounts with the same name and projects in the same
/// folder count as already there and stay as they are.
pub fn restore(app: &Core, path: &Path) -> Result<Restored> {
    let invalid = |e: &dyn std::fmt::Display| Problem::with("backup_invalid", e);
    let size = fs::metadata(path).map_err(|e| invalid(&e))?.len();
    if size > LARGEST {
        return Err(Problem::new("backup_invalid"));
    }
    let bytes = fs::read(path).map_err(|e| invalid(&e))?;
    let backup: Backup = serde_json::from_slice(&bytes).map_err(|e| invalid(&e))?;
    if backup.kind != KIND {
        return Err(Problem::new("backup_invalid"));
    }
    if backup.version > VERSION {
        return Err(Problem::new("backup_newer"));
    }

    // Homes first: an account must not be listed without one.
    let known: Vec<String> = app
        .store()
        .data()
        .accounts
        .iter()
        .map(|a| a.name.to_lowercase())
        .collect();
    let mut fresh = Vec::new();
    for account in &backup.accounts {
        let name = accounts::valid_name(&account.name)?;
        if known.contains(&name.to_lowercase()) {
            continue;
        }
        // A new ID, so that a made-up one can't point outside the accounts folder.
        let id = Uuid::new_v4().to_string();
        app.store().create_home(&id)?;
        fresh.push((id, name, account));
    }

    app.update(|data| {
        let mut ids = std::collections::HashMap::new();
        for copy in &backup.accounts {
            let same = |a: &&crate::model::Account| {
                a.name.to_lowercase() == copy.name.trim().to_lowercase()
            };
            if let Some(there) = data.accounts.iter().find(same) {
                ids.insert(copy.id.clone(), there.id.clone());
            }
        }
        for (id, name, copy) in &fresh {
            let taken = |folder: &String| {
                data.accounts.iter().any(|a| {
                    a.folders
                        .iter()
                        .any(|f| plain(Path::new(f)) == plain(Path::new(folder)))
                })
            };
            let folders = copy.folders.iter().filter(|f| !taken(f)).cloned().collect();
            let mut account = accounts::blank(id, name);
            account.note = copy.note.chars().take(200).collect();
            account.tags = accounts::valid_tags(copy.tags.clone());
            account.color = copy.color.min(accounts::COLORS - 1);
            account.share_dev_config = copy.share_dev_config;
            account.folders = folders;
            account.paused = copy.paused;
            account.price = copy.price.and_then(PlanPrice::valid);
            account.problem = Some(Problem::new("signed_out"));
            data.accounts.push(account);
            ids.insert(copy.id.clone(), id.clone());
        }

        let mut projects = 0;
        for copy in &backup.projects {
            let there = data
                .projects
                .iter()
                .any(|p| plain(Path::new(&p.path)) == plain(Path::new(&copy.path)));
            if copy.path.is_empty() || there {
                continue;
            }
            projects += 1;
            data.projects.push(Project {
                id: Uuid::new_v4().to_string(),
                name: copy.name.chars().take(80).collect(),
                path: copy.path.clone(),
                account_id: copy.account_id.as_ref().and_then(|id| ids.get(id).cloned()),
                last_opened_at: None,
                pinned: copy.pinned,
                tags: accounts::valid_tags(copy.tags.clone()),
                model: copy
                    .model
                    .clone()
                    .filter(|m| crate::agy::valid_model(&m.id)),
                mode: copy.mode,
                effort: copy.effort,
                remote_control: false,
                // Belongs to files that may not be there.
                agent: None,
                compact_at: copy.compact_at,
                sandbox: copy.sandbox,
                more_folders: Vec::new(),
                // Could make agy do more than the user expects from a list of names.
                args: String::new(),
            });
        }

        for copy in &backup.messages {
            let project = copy.project.as_ref().map(|path| {
                let wanted = plain(Path::new(path));
                let there = |p: &&Project| plain(Path::new(&p.path)) == wanted;
                data.projects.iter().find(there).map(|p| p.id.clone())
            });
            // One for a project that isn't there would never be offered.
            if let None | Some(Some(_)) = project {
                // One with the same name stays as it is.
                let _ = messages::save(data, None, &copy.name, &copy.text, project.flatten());
            }
        }

        let (new, old) = (&backup.settings, &mut data.settings);
        old.language = new.language.clone().or(old.language.take());
        old.close_to_tray = new.close_to_tray.unwrap_or(old.close_to_tray);
        old.mini_window = new.mini_window.unwrap_or(old.mini_window);
        old.account_order = new.account_order.unwrap_or(old.account_order);
        old.account_layout = new.account_layout.unwrap_or(old.account_layout);
        old.reset_display = new.reset_display.unwrap_or(old.reset_display);
        if let Some(layout) = &new.home_layout {
            old.home_layout.clone_from(layout);
        }
        old.project_order = new.project_order.unwrap_or(old.project_order);
        old.theme = new.theme.unwrap_or(old.theme);
        old.zoom = new.zoom.unwrap_or(old.zoom);
        old.hidden_models = new
            .hidden_models
            .clone()
            .unwrap_or(old.hidden_models.clone());
        old.check_updates = new.check_updates.unwrap_or(old.check_updates);
        old.usage_everywhere = new.usage_everywhere.unwrap_or(old.usage_everywhere);
        old.yuan = new.yuan.unwrap_or(old.yuan);
        old.quota_alerts = new.quota_alerts.unwrap_or(old.quota_alerts);
        old.alert_levels = new.alert_levels.unwrap_or(old.alert_levels);
        old.credits_alerts = new.credits_alerts.unwrap_or(old.credits_alerts);
        if let Some(threshold) = new.credits_alert_threshold {
            old.credits_alert_threshold = threshold.clamp(1, 1_000_000);
        }
        old.account_alerts = new.account_alerts.unwrap_or(old.account_alerts);
        old.task_alerts = new.task_alerts.unwrap_or(old.task_alerts);
        old.stay_awake = new.stay_awake.unwrap_or(old.stay_awake);
        old.refresh_minutes = new.refresh_minutes.unwrap_or(old.refresh_minutes);
        Ok(Restored {
            accounts: fresh.len(),
            projects,
        })
    })
}

#[cfg(test)]
mod tests {
    use super::SettingsCopy;
    use crate::model::{AccountLayout, ResetDisplay, Settings};

    #[test]
    fn layout_and_reset_display_deserialize_independently_of_home_layout() {
        let legacy: SettingsCopy = serde_json::from_str(r#"{"homeLayout":[["todo",true]]}"#)
            .expect("legacy settings copy should parse");
        assert_eq!(legacy.account_layout, None);
        assert_eq!(legacy.reset_display, None);

        let modern: SettingsCopy = serde_json::from_str(
            r#"{"accountLayout":"compact","resetDisplay":"hover","homeLayout":[["accounts",false]]}"#,
        )
        .expect("modern settings copy should parse");
        assert_eq!(modern.account_layout, Some(AccountLayout::Compact));
        assert_eq!(modern.reset_display, Some(ResetDisplay::Hover));

        let defaults = Settings::default();
        assert_eq!(defaults.account_layout, AccountLayout::Detailed);
        assert_eq!(defaults.reset_display, ResetDisplay::Always);
    }
}
