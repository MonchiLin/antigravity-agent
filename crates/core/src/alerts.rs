//! Tells the user when an account is about to run out, when it can be used again, and
//! when it can't be used because of a problem.

use serde::{Deserialize, Serialize};
use time::format_description::well_known::Rfc3339;
use time::OffsetDateTime;

use crate::core::{Core, Goal};
use crate::lang;
use crate::model::{Account, CreditsState, Quota, QuotaBucket};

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
fn told_about(code: &str) -> Option<&'static str> {
    Some(match code {
        "signed_out" => "problem.signed_out",
        "wrong_account" => "problem.wrong_account",
        "blocked" => "problem.blocked",
        "verify" => "problem.verify",
        "region" => "problem.region",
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
    let about = account.problem.as_ref().and_then(|p| told_about(&p.code));
    let Some(about) = about else { return };
    let title = lang::text(app, "alert.attention", &[("name", &account.name)]);
    let goal = Goal::Account {
        id: account.id.clone(),
    };
    app.host().notify(title, lang::text(app, about, &[]), goal);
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
    let group = [("group", news.group.as_str())];
    let name = match news.window.as_str() {
        "weekly" => lang::text(app, "alert.weekly", &group),
        "5h" => lang::text(app, "alert.five_hour", &group),
        _ => news.group.clone(),
    };
    let name = name.trim();
    // Rounded down, like in the window.
    let left = (news.left * 100.0).floor().to_string();
    if let Some(at) = news.runs_out {
        let seconds =
            i64::try_from(at).unwrap_or(i64::MAX) - OffsetDateTime::now_utc().unix_timestamp();
        let time = span(app, (seconds / 60).max(1));
        let values = [("name", name), ("left", &left), ("time", &time)];
        return lang::text(app, "alert.runs_out", &values);
    }
    let wait = (!news.recovered)
        .then(|| news.resets_at.as_deref().and_then(parse))
        .flatten()
        .map(|at| (at - OffsetDateTime::now_utc()).whole_minutes())
        .filter(|minutes| *minutes > 0)
        .map(|minutes| span(app, minutes));
    match wait {
        Some(time) => {
            let values = [("name", name), ("left", &left), ("time", &time)];
            lang::text(app, "alert.left_resets", &values)
        }
        None => lang::text(app, "alert.left", &[("name", name), ("left", &left)]),
    }
}

/// Such as "3 h".
fn span(app: &Core, minutes: i64) -> String {
    let (days, hours) = (minutes / 1440, minutes / 60);
    let (key, n) = if days > 0 {
        ("alert.days", days)
    } else if hours > 0 {
        ("alert.hours", hours)
    } else {
        ("alert.minutes", minutes)
    };
    lang::text(app, key, &[("n", &n.to_string())])
}

/// One notification for everything new about the account.
pub fn show(app: &Core, account: &Account, news: &[News]) {
    if news.is_empty() {
        return;
    }
    let recovered = news.iter().all(|n| n.recovered);
    // Otherwise something is low already, which matters more.
    let early = news.iter().all(|n| n.runs_out.is_some());
    let title = if early {
        "alert.may_run_out"
    } else if news.iter().all(|n| n.refilled) {
        "alert.refilled"
    } else if recovered && account.alerts.iter().any(|alert| alert.level > 0) {
        // Something else is still low, so don't promise that it works again.
        "alert.partly_back"
    } else if recovered {
        "alert.back"
    } else {
        "alert.low"
    };
    let title = lang::text(app, title, &[("name", &account.name)]);
    let lines: Vec<String> = news.iter().map(|n| text(n, app)).collect();
    let goal = Goal::Account {
        id: account.id.clone(),
    };
    app.host().notify(title, lines.join("\n"), goal);
}

/// Evaluates whether a confirmed AI credits balance should trigger a low-credits notification.
/// Fires once when `amount <= threshold`, stays quiet until balance recovers strictly above
/// `threshold`, and ignores unreadable or unsupported states without disarming.
pub fn update_credits(
    alerted: &mut bool,
    state: Option<CreditsState>,
    threshold: u32,
) -> Option<f64> {
    if threshold == 0 {
        return None;
    }
    let Some(CreditsState::Available { amount, .. }) = state else {
        return None;
    };
    if !amount.is_finite() || amount < 0.0 {
        return None;
    }
    if amount <= f64::from(threshold) {
        if !*alerted {
            *alerted = true;
            return Some(amount);
        }
        None
    } else {
        *alerted = false;
        None
    }
}

pub fn show_credits(app: &Core, account: &Account, amount: f64, threshold: u32) {
    let (title_key, body) = if amount <= 0.0 {
        (
            "alert.credits_zero",
            lang::text(app, "alert.credits_zero_body", &[]),
        )
    } else {
        let left = if (amount.fract()).abs() < 1e-6 {
            format!("{amount:.0}")
        } else {
            format!("{amount:.1}")
        };
        let limit = threshold.to_string();
        (
            "alert.credits_low",
            lang::text(
                app,
                "alert.credits_body",
                &[("left", &left), ("threshold", &limit)],
            ),
        )
    };
    let title = lang::text(app, title_key, &[("name", &account.name)]);
    let goal = Goal::Account {
        id: account.id.clone(),
    };
    app.host().notify(title, body, goal);
}

#[cfg(test)]
mod tests {
    use super::update_credits;
    use crate::model::CreditsState;

    #[test]
    fn credits_alert_fires_once_and_rearms_above_threshold() {
        let mut alerted = false;
        // Above threshold: silent.
        assert_eq!(
            update_credits(
                &mut alerted,
                Some(CreditsState::Available {
                    amount: 150.0,
                    checked_at: 1,
                }),
                100
            ),
            None
        );
        assert!(!alerted);

        // Hits threshold (<= 100): fires once.
        assert_eq!(
            update_credits(
                &mut alerted,
                Some(CreditsState::Available {
                    amount: 100.0,
                    checked_at: 2,
                }),
                100
            ),
            Some(100.0)
        );
        assert!(alerted);

        // Drops further including to 0: stays quiet.
        assert_eq!(
            update_credits(
                &mut alerted,
                Some(CreditsState::Available {
                    amount: 0.0,
                    checked_at: 3,
                }),
                100
            ),
            None
        );
        assert!(alerted);

        // Unreadable or unsupported does not disarm or fire.
        assert_eq!(
            update_credits(
                &mut alerted,
                Some(CreditsState::Unreadable { checked_at: 4 }),
                100
            ),
            None
        );
        assert!(alerted);
        assert_eq!(
            update_credits(
                &mut alerted,
                Some(CreditsState::Unsupported { checked_at: 5 }),
                100
            ),
            None
        );
        assert!(alerted);

        // Recovers strictly above threshold: re-arms without firing.
        assert_eq!(
            update_credits(
                &mut alerted,
                Some(CreditsState::Available {
                    amount: 101.0,
                    checked_at: 6,
                }),
                100
            ),
            None
        );
        assert!(!alerted);

        // Drops again: fires again.
        assert_eq!(
            update_credits(
                &mut alerted,
                Some(CreditsState::Available {
                    amount: 95.0,
                    checked_at: 7,
                }),
                100
            ),
            Some(95.0)
        );
        assert!(alerted);
    }
}
