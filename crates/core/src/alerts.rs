//! What is worth telling the user about the quota of an account.

use serde::{Deserialize, Serialize};
use time::format_description::well_known::Rfc3339;
use time::OffsetDateTime;

use crate::model::{Quota, QuotaBucket};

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
    pub group: String,
    pub window: String,
    pub left: f64,
    pub resets_at: Option<String>,
    pub recovered: bool,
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
        }
    }
}
