//! Tells the user when an account is about to run out, and when it can be used
//! again.

use serde::{Deserialize, Serialize};
use tauri::AppHandle;
use time::format_description::well_known::Rfc3339;
use time::OffsetDateTime;

use crate::lang::pick;
use crate::model::{Account, Quota, QuotaBucket};
use crate::tray;

/// Remaining shares that are worth a notification, from the first to the last.
pub const LEVELS: [f64; 2] = [0.25, 0.10];
/// The shortest limit lasts five hours, so a reset moves its time by more than
/// this. Smaller changes are the same period reported slightly differently.
const SAME_PERIOD: i64 = 2 * 60 * 60;

/// The last notification about one limit. Saved, so a restart doesn't repeat it.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Alert {
    bucket: String,
    level: usize,
    resets_at: Option<String>,
}

/// What to tell about one limit.
#[derive(Debug)]
pub struct News {
    group: String,
    window: String,
    left: f64,
    resets_at: Option<String>,
    recovered: bool,
}

/// Compares the new quota with what the user already knows.
pub fn update(alerts: &mut Vec<Alert>, quota: &Quota) -> Vec<News> {
    let mut news = Vec::new();
    // Limits that are gone or no longer shown shouldn't come back as news.
    alerts.retain(|alert| {
        quota
            .groups
            .iter()
            .flat_map(|group| &group.buckets)
            .any(|bucket| bucket.id == alert.bucket)
    });
    for group in &quota.groups {
        for bucket in &group.buckets {
            let level = LEVELS.iter().filter(|l| bucket.remaining < **l).count();
            let known = alerts.iter().position(|a| a.bucket == bucket.id);
            let told = known.map(|i| alerts.remove(i));
            let told_level = told.as_ref().map_or(0, |alert| {
                if same_period(alert.resets_at.as_deref(), bucket.resets_at.as_deref()) {
                    alert.level
                } else {
                    0
                }
            });
            let recovered = told.is_some() && level == 0;
            if level > told_level || recovered {
                news.push(News::new(&group.name, bucket, recovered));
            }
            if level > 0 {
                alerts.push(Alert {
                    bucket: bucket.id.clone(),
                    level: level.max(told_level),
                    resets_at: bucket.resets_at.clone(),
                });
            }
        }
    }
    news
}

fn same_period(before: Option<&str>, after: Option<&str>) -> bool {
    match (before.and_then(parse), after.and_then(parse)) {
        (Some(before), Some(after)) => (after - before).whole_seconds().abs() < SAME_PERIOD,
        // Without both times a repeated notification would be a guess.
        _ => true,
    }
}

pub fn is_past(time: Option<&str>) -> bool {
    time.and_then(parse)
        .is_some_and(|at| at <= OffsetDateTime::now_utc())
}

fn parse(time: &str) -> Option<OffsetDateTime> {
    OffsetDateTime::parse(time, &Rfc3339).ok()
}

impl News {
    fn new(group: &str, bucket: &QuotaBucket, recovered: bool) -> Self {
        Self {
            group: group.to_owned(),
            window: bucket.window.clone(),
            left: bucket.remaining,
            resets_at: bucket.resets_at.clone(),
            recovered,
        }
    }

    fn text(&self, app: &AppHandle) -> String {
        let window = match self.window.as_str() {
            "weekly" => pick(app, ["weekly", "每周", "每週"]),
            "5h" => pick(app, ["5-hour", "5 小时", "5 小時"]),
            _ => "",
        };
        let name = format!("{} {window}", self.group);
        let name = name.trim();
        // Rounded down, like in the window.
        let left = (self.left * 100.0).floor();
        let wait = (!self.recovered)
            .then(|| self.resets_at.as_deref().and_then(parse))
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
    let lines: Vec<String> = news.iter().map(|n| n.text(app)).collect();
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
            tray::show_window(&app);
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
                    tray::show_window(&app);
                }
            });
        }
    });
}
