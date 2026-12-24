//! Tells the user when an account is about to run out, and when it can be used
//! again.

pub use antigravity_agent_core::alerts::*;
use tauri::AppHandle;
use time::OffsetDateTime;

use crate::lang::pick;
use crate::model::Account;
use crate::window;

fn text(news: &News, app: &AppHandle) -> String {
    let window = match news.window.as_str() {
        "weekly" => pick(app, ["weekly", "每周", "每週"]),
        "5h" => pick(app, ["5-hour", "5 小时", "5 小時"]),
        _ => "",
    };
    let name = format!("{} {window}", news.group);
    let name = name.trim();
    // Rounded down, like in the window.
    let left = (news.left * 100.0).floor();
    let wait = (!news.recovered)
        .then(|| news.resets_at.as_deref().and_then(parse))
        .flatten()
        .map(|at| (at - OffsetDateTime::now_utc()).whole_minutes())
        .filter(|minutes| *minutes > 0)
        .map(|minutes| wait(app, minutes))
        .unwrap_or_default();
    pick(
        app,
        [
            format!("{name}: {left}% left{wait}"),
            format!("{name}：剩余 {left}%{wait}"),
            format!("{name}：剩餘 {left}%{wait}"),
        ],
    )
}

fn wait(app: &AppHandle, minutes: i64) -> String {
    let (days, hours) = (minutes / 1440, minutes / 60);
    let [en, cn, tw] = if days > 0 {
        [
            format!("{days} d"),
            format!("{days} 天"),
            format!("{days} 天"),
        ]
    } else if hours > 0 {
        [
            format!("{hours} h"),
            format!("{hours} 小时"),
            format!("{hours} 小時"),
        ]
    } else {
        [
            format!("{minutes} min"),
            format!("{minutes} 分钟"),
            format!("{minutes} 分鐘"),
        ]
    };
    pick(
        app,
        [
            format!(", resets in {en}"),
            format!("，{cn}后重置"),
            format!("，{tw}後重置"),
        ],
    )
}

/// One notification for everything new about the account.
pub fn show(app: &AppHandle, account: &Account, news: &[News]) {
    if news.is_empty() {
        return;
    }
    let name = &account.name;
    let recovered = news.iter().all(|n| n.recovered);
    let title = if recovered && !account.alerts.is_empty() {
        // Something else is still low, so don't promise that it works again.
        pick(
            app,
            [
                format!("{name}: some quota is back"),
                format!("{name} 的部分额度已恢复"),
                format!("{name} 的部分額度已恢復"),
            ],
        )
    } else if recovered {
        pick(
            app,
            [
                format!("{name} can be used again"),
                format!("{name} 的额度已恢复"),
                format!("{name} 的額度已恢復"),
            ],
        )
    } else {
        pick(
            app,
            [
                format!("{name} is running low"),
                format!("{name} 的额度不多了"),
                format!("{name} 的額度不多了"),
            ],
        )
    };
    let lines: Vec<String> = news.iter().map(|n| text(n, app)).collect();
    notify(app, title, lines.join("\n"));
}

/// Clicking the notification brings up the window.
#[cfg(windows)]
pub fn notify(app: &AppHandle, title: String, body: String) {
    use tauri_winrt_notification::Toast;

    // Windows only shows notifications of installed programs.
    let id = if cfg!(debug_assertions) {
        Toast::POWERSHELL_APP_ID.to_owned()
    } else {
        app.config().identifier.clone()
    };
    let app = app.clone();
    let _ = Toast::new(&id)
        .title(&title)
        .text1(&body)
        .on_activated(move |_| {
            window::show(&app);
            Ok(())
        })
        .show();
}

#[cfg(not(windows))]
pub fn notify(app: &AppHandle, title: String, body: String) {
    let app = app.clone();
    // Waits for the click.
    std::thread::spawn(move || {
        // Only works from the app bundle, not with `tauri dev`.
        #[cfg(target_os = "macos")]
        let _ = notify_rust::set_application(&app.config().identifier);
        let mut notification = notify_rust::Notification::new();
        notification.summary(&title).body(&body);
        #[cfg(target_os = "linux")]
        notification
            .appname("Antigravity Agent")
            .icon("antigravity-agent")
            .action("default", "default");
        if let Ok(shown) = notification.show() {
            shown.wait_for_action(|action| {
                if action == "default" {
                    window::show(&app);
                }
            });
        }
    });
}
