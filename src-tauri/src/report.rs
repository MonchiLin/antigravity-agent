//! Describes this installation for a bug report. People paste it in public, so it
//! is built from chosen facts and never from names, addresses or free text.

use std::fmt::Write;
use std::path::Path;

use tauri::AppHandle;

use crate::launch;
use crate::model::Account;
use crate::store::store;
use crate::{agy, desktop};

pub fn text(app: &AppHandle) -> String {
    let store = store(app);
    let data = store.data().clone();
    let agy = store.agy.lock().unwrap().clone();
    let settings = &data.settings;
    let mut text = String::new();
    let mut line = |name: &str, value: String| {
        let _ = writeln!(text, "{name}: {value}");
    };

    line("Antigravity Agent", app.package_info().version.to_string());
    let system = os_info::get();
    line(
        "System",
        format!("{} {}", system.os_type(), system.version()),
    );
    line("Processor", std::env::consts::ARCH.to_owned());
    line(
        "Browser engine",
        tauri::webview_version().unwrap_or_else(|_| "unknown".into()),
    );
    line(
        "agy",
        match &agy {
            None => "not found".into(),
            Some(agy) => format!(
                "{} in {}{}",
                agy.version,
                place(&agy.path, &store.real_home, settings.agy_path.is_some()),
                agy.problem
                    .as_ref()
                    .map(|p| format!(", {}", p.code))
                    .unwrap_or_default()
            ),
        },
    );
    let found = desktop::find(settings.app_path.as_deref(), &store.real_home);
    line(
        "Antigravity",
        found.map_or("not found".into(), |path| {
            place(
                &path.to_string_lossy(),
                &store.real_home,
                settings.app_path.is_some(),
            )
        }),
    );
    line(
        "Terminal",
        settings
            .terminal
            .clone()
            .or_else(|| launch::terminals().first().map(|t| t.id.to_owned()))
            .unwrap_or_else(|| "none".into()),
    );
    line(
        "Settings",
        format!(
            "language {}, every {} min, tray {}, alerts {}, switch {:?}, zoom {}, theme {:?}",
            settings.language.as_deref().unwrap_or("system"),
            settings.refresh_minutes,
            settings.close_to_tray,
            settings.quota_alerts,
            settings.switch_mode,
            settings.zoom,
            settings.theme,
        ),
    );
    line("Projects", data.projects.len().to_string());
    let running = store.running.lock().unwrap().clone();
    let checked = store.app_accounts.lock().unwrap().clone();
    for (index, account) in data.accounts.iter().enumerate() {
        let app = match checked.get(&account.id) {
            Some(state) => format!("app {}", state.code()),
            None if running.contains(&account.id) => "app open".into(),
            None => "app closed".into(),
        };
        line(
            &format!("Account {}", index + 1),
            format!("{}, {app}", describe(account)),
        );
    }
    text
}

fn describe(account: &Account) -> String {
    if account.paused {
        return "paused".into();
    }
    let mut parts = vec![account
        .plan
        .as_ref()
        .map_or("plan unknown".into(), |plan| plan.id.clone())];
    parts.push(match &account.quota {
        None => "no quota".into(),
        Some(quota) => format!(
            "{} limits checked {} min ago",
            quota.groups.iter().map(|g| g.buckets.len()).sum::<usize>(),
            crate::model::now().saturating_sub(quota.updated_at) / 60
        ),
    });
    if let Some(problem) = &account.problem {
        parts.push(format!("problem {}", problem.code));
        // Already without anything private, but hidden once more after changes to
        // what is saved.
        if let Some(detail) = &problem.detail {
            parts.push(format!("\"{}\"", agy::hide_private(detail)));
        }
    }
    let shares = [
        (account.share_dev_config, "tools"),
        (account.share_ssh, "ssh"),
        (account.share_skills, "skills"),
        (account.share_plugins, "plugins"),
        (!account.shared_mcp.is_empty(), "mcp"),
        (
            !account.git_name.is_empty() || !account.git_email.is_empty(),
            "own git",
        ),
        (account.ssh_key.is_some(), "own ssh key"),
        (!account.proxy.is_empty(), "own proxy"),
    ];
    let shares: Vec<&str> = shares
        .iter()
        .filter(|(on, _)| *on)
        .map(|(_, n)| *n)
        .collect();
    parts.push(format!(
        "uses {}",
        if shares.is_empty() {
            "nothing".into()
        } else {
            shares.join("+")
        }
    ));
    parts.join(", ")
}

/// Where a program is, without the rest of the path.
fn place(path: &str, real_home: &Path, chosen: bool) -> String {
    let inside = Path::new(path).starts_with(real_home);
    let place = if inside {
        "the user's folder"
    } else {
        "a system folder"
    };
    if chosen {
        format!("{place} (chosen by hand)")
    } else {
        place.into()
    }
}
