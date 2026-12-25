//! Tells the user when an account is about to run out, when it can be used again, and
//! when it can't be used because of a problem.

use serde::{Deserialize, Serialize};
use time::format_description::well_known::Rfc3339;
use time::OffsetDateTime;

use crate::core::{Core, Goal};
use crate::lang::pick;
use crate::model::{Account, Quota, QuotaBucket};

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
    /// The user knows that it won't last until the reset.
    #[serde(default)]
    early: bool,
}

/// What to tell about one limit.
#[derive(Debug)]
pub struct News {
    pub group: String,
    pub window: String,
    pub left: f64,
    pub resets_at: Option<String>,
    pub recovered: bool,
    /// Google gave back what was used, before the reset.
    pub refilled: bool,
    /// It isn't low yet, but at the recent pace it is used up at this time.
    pub runs_out: Option<u64>,
}

/// When a limit is used up at the recent pace, if that is well before its reset. The pace
/// changes with every check, so a small excess may be gone with the next one.
fn runs_out_early(bucket: &QuotaBucket) -> Option<u64> {
    let margin = match bucket.window.as_str() {
        "5h" => 30 * 60,
        "weekly" => 12 * 60 * 60,
        _ => return None,
    };
    let resets = bucket.resets_at.as_deref().and_then(parse)?;
    let resets = u64::try_from(resets.unix_timestamp()).ok()?;
    bucket.runs_out.filter(|at| at + margin <= resets)
}

/// Compares the new quota with what the user already knows.
/// Finds what is new since the last notifications. The levels are remaining shares, from
/// the first to the last. `before` is the time of the check before this one.
pub fn update(
    alerts: &mut Vec<Alert>,
    quota: &Quota,
    levels: [f64; 2],
    before: Option<u64>,
) -> Vec<News> {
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
            let level = levels.iter().filter(|l| bucket.remaining < **l).count();
            let known = alerts.iter().position(|a| a.bucket == bucket.id);
            let told = known.map(|i| alerts.remove(i));
            // One that was found earlier is no news any more.
            let refilled = before.is_some() && bucket.refilled == before;
            let current = told.as_ref().filter(|alert| {
                !refilled && same_period(alert.resets_at.as_deref(), bucket.resets_at.as_deref())
            });
            let told_level = current.map_or(0, |alert| alert.level);
            let told_early = current.is_some_and(|alert| alert.early);
            let recovered = level == 0 && (refilled || told.is_some_and(|alert| alert.level > 0));
            // It doesn't help before the weekly limit is back, which is news of its own.
            if level > told_level || (recovered && !group.is_blocked(bucket)) {
                news.push(News {
                    refilled,
                    ..News::new(&group.name, bucket, recovered)
                });
            }
            // Once it is low, the user knows already.
            let early = runs_out_early(bucket)
                .filter(|_| level == 0 && !told_early && !group.is_blocked(bucket));
            if early.is_some() {
                news.push(News {
                    runs_out: early,
                    ..News::new(&group.name, bucket, false)
                });
            }
            let early = told_early || early.is_some();
            if level > 0 || early {
                alerts.push(Alert {
                    bucket: bucket.id.clone(),
                    level: level.max(told_level),
                    resets_at: bucket.resets_at.clone(),
                    early,
                });
            }
        }
    }
    news
}

/// The problems only the user can solve, and what the notification says about them.
fn told_about(code: &str) -> Option<[&'static str; 3]> {
    Some(match code {
        "signed_out" => [
            "Signed out. Sign in again to keep using it.",
            "已退出登录，重新登录后可以继续使用。",
            "已登出，重新登入後可以繼續使用。",
        ],
        "wrong_account" => [
            "agy is signed in with another Google account. Sign in again to keep using this one.",
            "agy 登录的是另一个 Google 账号，重新登录后可以继续使用这个账号。",
            "agy 登入的是另一個 Google 帳號，重新登入後可以繼續使用這個帳號。",
        ],
        "blocked" => [
            "Google has suspended Antigravity access for this account.",
            "Google 已停用这个账号的 Antigravity 权限。",
            "Google 已停用這個帳號的 Antigravity 權限。",
        ],
        "verify" => [
            "Google wants you to verify this account.",
            "Google 要求验证这个账号。",
            "Google 要求驗證這個帳號。",
        ],
        "region" => [
            "Antigravity isn't available in this location.",
            "当前地区不能使用 Antigravity。",
            "目前地區無法使用 Antigravity。",
        ],
        _ => return None,
    })
}

/// Whether the user has to hear about the account's problem, and remembers that they did.
/// A check that failed for another reason, such as without a connection, says nothing new.
pub fn is_new_problem(account: &mut Account) -> bool {
    let Some(code) = account.problem.as_ref().map(|p| p.code.clone()) else {
        account.told_problem = None;
        return false;
    };
    if told_about(&code).is_none() || account.told_problem.as_ref() == Some(&code) {
        return false;
    }
    account.told_problem = Some(code);
    true
}

pub fn show_problem(app: &Core, account: &Account) {
    let texts = account.problem.as_ref().and_then(|p| told_about(&p.code));
    let Some(texts) = texts else { return };
    let name = &account.name;
    let title = pick(
        app,
        [
            format!("{name} needs your attention"),
            format!("{name} 需要处理"),
            format!("{name} 需要處理"),
        ],
    );
    let goal = Goal::Account {
        id: account.id.clone(),
    };
    app.host().notify(title, pick(app, texts).to_owned(), goal);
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

pub fn parse(time: &str) -> Option<OffsetDateTime> {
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
            refilled: false,
            runs_out: None,
        }
    }
}

fn text(news: &News, app: &Core) -> String {
    let window = match news.window.as_str() {
        "weekly" => pick(app, ["weekly", "每周", "每週"]),
        "5h" => pick(app, ["5-hour", "5 小时", "5 小時"]),
        _ => "",
    };
    let name = format!("{} {window}", news.group);
    let name = name.trim();
    // Rounded down, like in the window.
    let left = (news.left * 100.0).floor();
    if let Some(at) = news.runs_out {
        let seconds =
            i64::try_from(at).unwrap_or(i64::MAX) - OffsetDateTime::now_utc().unix_timestamp();
        let time = span(app, (seconds / 60).max(1));
        return pick(
            app,
            [
                format!("{name}: {left}% left, used up in about {time} at this pace"),
                format!("{name}：剩余 {left}%，按最近的速度约 {time}后用完"),
                format!("{name}：剩餘 {left}%，按最近的速度約 {time}後用完"),
            ],
        );
    }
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

/// Such as "3 h".
fn span(app: &Core, minutes: i64) -> String {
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
    pick(app, [en, cn, tw])
}

fn wait(app: &Core, minutes: i64) -> String {
    let time = span(app, minutes);
    pick(
        app,
        [
            format!(", resets in {time}"),
            format!("，{time}后重置"),
            format!("，{time}後重置"),
        ],
    )
}

/// One notification for everything new about the account.
pub fn show(app: &Core, account: &Account, news: &[News]) {
    if news.is_empty() {
        return;
    }
    let name = &account.name;
    let recovered = news.iter().all(|n| n.recovered);
    // Otherwise something is low already, which matters more.
    let early = news.iter().all(|n| n.runs_out.is_some());
    let title = if early {
        pick(
            app,
            [
                format!("{name} may run out before the reset"),
                format!("{name} 的额度可能撑不到重置"),
                format!("{name} 的額度可能撐不到重設"),
            ],
        )
    } else if news.iter().all(|n| n.refilled) {
        pick(
            app,
            [
                format!("{name}: quota given back early"),
                format!("{name} 的额度提前恢复了"),
                format!("{name} 的額度提前恢復了"),
            ],
        )
    } else if recovered && account.alerts.iter().any(|alert| alert.level > 0) {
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
    let goal = Goal::Account {
        id: account.id.clone(),
    };
    app.host().notify(title, lines.join("\n"), goal);
}
