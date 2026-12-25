//! Remembers what each quota check said, and guesses whether a limit will be used up
//! before it resets. Google only tells the current numbers.

use std::collections::BTreeMap;
use std::fs::{self, OpenOptions};
use std::io::{self, Write};
use std::path::Path;

use serde::{Deserialize, Serialize};
use time::format_description::well_known::Rfc3339;
use time::OffsetDateTime;

use crate::model::{Quota, QuotaBucket};

/// In the account's folder, so it goes away together with the account.
const FILE: &str = "quota-history.jsonl";
const HOUR: u64 = 60 * 60;
const KEEP: u64 = 30 * 24 * HOUR;
/// The same as in alerts.rs: smaller changes are the same period.
const SAME_PERIOD: u64 = 2 * HOUR;
/// Google's numbers jump a little, so less than this says nothing about the pace.
const LEAST_USED: f64 = 0.02;

/// One check.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Point {
    pub at: u64,
    pub limits: BTreeMap<String, Limit>,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
pub struct Limit {
    pub left: f64,
    /// In seconds since 1970.
    pub resets: Option<u64>,
}

/// Saves the check and fills in when each limit will be used up. A problem with the
/// file only costs the history, not the quota.
pub fn record(home: &Path, quota: &mut Quota) {
    let mut points = read(home);
    let point = Point {
        at: quota.updated_at,
        limits: quota
            .groups
            .iter()
            .flat_map(|group| &group.buckets)
            .map(|bucket| (bucket.id.clone(), limit(bucket)))
            .collect(),
    };
    let _ = save(home, &points, &point);
    points.push(point);
    for bucket in quota.groups.iter_mut().flat_map(|group| &mut group.buckets) {
        bucket.refilled = refilled(&points, bucket);
        (bucket.pace, bucket.runs_out) = forecast(&points, bucket).unzip();
        bucket.runs_out = bucket.runs_out.filter(|at| *at > 0);
    }
}

pub fn read(home: &Path) -> Vec<Point> {
    fs::read_to_string(home.join(FILE))
        .unwrap_or_default()
        .lines()
        .filter_map(|line| serde_json::from_str(line).ok())
        .collect()
}

pub fn forget(home: &Path) {
    let _ = fs::remove_file(home.join(FILE));
}

fn limit(bucket: &QuotaBucket) -> Limit {
    let resets = bucket
        .resets_at
        .as_deref()
        .and_then(|at| OffsetDateTime::parse(at, &Rfc3339).ok())
        .and_then(|at| u64::try_from(at.unix_timestamp()).ok());
    Limit {
        left: bucket.remaining,
        resets,
    }
}

fn save(home: &Path, before: &[Point], point: &Point) -> io::Result<()> {
    let file = home.join(FILE);
    let line = |point: &Point| serde_json::to_string(point).map(|text| text + "\n");
    // Old checks are dropped once a day rather than each time.
    let old = |p: &&Point, more: u64| p.at + KEEP + more < point.at;
    if before.first().is_some_and(|first| old(&first, 24 * HOUR)) {
        let mut text = String::new();
        for kept in before.iter().filter(|p| !old(p, 0)) {
            text += &line(kept)?;
        }
        let part = file.with_extension("part");
        fs::write(&part, text)?;
        fs::rename(&part, &file)?;
    }
    OpenOptions::new()
        .create(true)
        .append(true)
        .open(file)?
        .write_all(line(point)?.as_bytes())
}

/// The last check before Google gave back a weekly quota early. The time of its reset stays
/// the same then.
fn refilled(points: &[Point], bucket: &QuotaBucket) -> Option<u64> {
    /// Google's numbers go up a little now and then.
    const LEAST_BACK: f64 = 0.05;
    if bucket.window != "weekly" {
        return None;
    }
    let mut after = limit(bucket);
    let resets = after.resets?;
    for point in points.iter().rev() {
        let Some(then) = point.limits.get(&bucket.id) else {
            continue;
        };
        if then
            .resets
            .is_none_or(|at| at.abs_diff(resets) >= SAME_PERIOD)
        {
            break;
        }
        if after.left - then.left >= LEAST_BACK {
            return Some(point.at);
        }
        after = *then;
    }
    None
}

/// The recent pace, and when the limit is used up with it, or 0 if that isn't before its
/// reset. Nothing while there is too little to go by.
fn forecast(points: &[Point], bucket: &QuotaBucket) -> Option<(f64, u64)> {
    // How far back the pace is measured, and how much of that has to be known. A week
    // needs most of a day, or a busy afternoon would count as if nobody ever slept.
    let (back, least) = match bucket.window.as_str() {
        "5h" => (HOUR, HOUR / 4),
        "weekly" => (24 * HOUR, 20 * HOUR),
        _ => return None,
    };
    let last = points.last()?;
    let now = limit(bucket);
    let resets = now.resets?;
    let mut start = (last.at, now.left);
    for point in points.iter().rev().skip(1) {
        let Some(then) = point.limits.get(&bucket.id) else {
            break;
        };
        // Before a reset there was less left, or another time to wait for.
        let same = then
            .resets
            .is_some_and(|at| at.abs_diff(resets) < SAME_PERIOD);
        if !same || then.left + LEAST_USED < start.1 || point.at > start.0 {
            break;
        }
        // What happened long ago only counts when nothing newer is known.
        if last.at - point.at > back && last.at - start.0 >= least {
            break;
        }
        start = (point.at, then.left);
    }
    let (time, used) = (last.at - start.0, start.1 - now.left);
    if time < least || now.left <= 0.0 {
        return None;
    }
    #[allow(clippy::cast_precision_loss)]
    let pace = used.max(0.0) / time as f64 * (24 * HOUR) as f64;
    if used < LEAST_USED {
        return Some((pace, 0));
    }
    #[allow(
        clippy::cast_precision_loss,
        clippy::cast_possible_truncation,
        clippy::cast_sign_loss
    )]
    let at = last.at + (now.left / used * time as f64) as u64;
    Some((pace, if at < resets { at } else { 0 }))
}
