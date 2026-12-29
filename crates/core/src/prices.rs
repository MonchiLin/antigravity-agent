//! What the models cost with an API key, in US dollars for a million tokens.
//! <https://ai.google.dev/gemini-api/docs/pricing>
//! <https://ai.google.dev/gemini-api/docs/caching#gemini-4-caching-pricing-changes>
//! <https://platform.claude.com/docs/en/about-claude/pricing>
//!
//! Only models whose price is known for sure.
//!
//! The Orchestrator plans with one model and works with another, and the transcript has the
//! model of each answer. Programs that use agy through ACP get names of their own there:
//! `gemini-pro-orchestrator-neon` plans with Neon, `gemini-pro-orchestrator` with Carbon,
//! and the same with `-argon` or `-g1-pro` with Argon. `gemini-flash-worker-agy` is
//! Hydrogen. The first name that fits counts, so the one with `-neon` has to come before
//! the one without anything.
//!
//! Requests to gemini-4-argon go to gemini-4-carbon since December 15, 2026, at its price.
//! Starting January 12, 2027, Gemini 4 models charge 1.25x input price for cache writes.
//! When transcripts don't record cache write tokens, the quote flags `missing_cache_write`
//! instead of guessing them.
//!
//! The table is part of the program. The app also reads the one on the main branch now
//! and then, so a new price doesn't have to wait for a release, and keeps it in a file.

use std::fs;
use std::path::Path;
use std::sync::LazyLock;

use serde::{Deserialize, Serialize};
use time::OffsetDateTime;

/// Where the newest table is.
pub const SOURCE: &str = "https://raw.githubusercontent.com/MonchiLin/antigravity-agent/master/crates/core/src/prices.json";
const FILE: &str = "prices.json";
/// Goes up when the table changes in a way that this program wouldn't understand.
const VERSION: u32 = 1;
/// The table is small, so anything longer isn't it.
pub const MOST: usize = 100_000;
/// Default billing tier when none is recorded.
pub const STANDARD_TIER: &str = "standard";

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Table {
    version: u32,
    /// The day on which the prices were looked at, such as "2026-12-30".
    pub checked: String,
    /// Chinese yuan for a US dollar on that day.
    yuan: f64,
    models: Vec<Price>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
struct Price {
    names: Vec<String>,
    input: f64,
    cached: f64,
    output: f64,
    /// Historical and scheduled rates ordered by UTC effective date (`from`).
    /// Omitted in older cached tables; falls back to the flat prices above when empty.
    #[serde(default)]
    rates: Vec<Rate>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Rate {
    /// UTC date (inclusive) when this rate takes effect, such as "2027-01-12".
    pub from: String,
    #[serde(default = "default_tier")]
    pub tier: String,
    pub input: f64,
    pub cached: f64,
    pub output: f64,
    /// Price per million cache-write tokens, when charged separately.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cache_write: Option<f64>,
}

fn default_tier() -> String {
    STANDARD_TIER.to_owned()
}

/// Inputs for pricing a single answer or time-aligned bucket.
pub struct TokensInput<'a> {
    pub model: &'a str,
    pub tier: &'a str,
    /// Unix timestamp in seconds, or `None` when the usage date isn't known.
    pub at: Option<i64>,
    pub input: u64,
    pub cached: u64,
    pub cache_write: Option<u64>,
    pub output: u64,
}

/// API-equivalent cost estimate, cache read savings, effective dates, and missing items.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Quote {
    /// Estimated API-equivalent cost in US dollars, or `None` when nothing could be priced.
    pub cost: Option<f64>,
    /// Estimated savings from reading cache instead of regular input, in US dollars.
    pub cache_savings: Option<f64>,
    /// Unique UTC effective dates (`YYYY-MM-DD`) of the rates used, sorted ascending.
    #[serde(default)]
    pub effective_dates: Vec<String>,
    /// Billing tier matched (such as "standard"), when priced.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tier: Option<String>,
    #[serde(default)]
    pub missing_model: bool,
    #[serde(default)]
    pub missing_history: bool,
    #[serde(default)]
    pub missing_cache_write: bool,
}

impl Quote {
    /// Whether any part of the estimate couldn't be priced completely.
    pub fn partly(&self) -> bool {
        self.missing_model || self.missing_history || self.missing_cache_write
    }

    /// Adds another quote into this aggregate.
    pub fn add(&mut self, other: &Self) {
        if let Some(cost) = other.cost {
            self.cost = Some(self.cost.unwrap_or(0.0) + cost);
        }
        if let Some(savings) = other.cache_savings {
            self.cache_savings = Some(self.cache_savings.unwrap_or(0.0) + savings);
        }
        for date in &other.effective_dates {
            if !self.effective_dates.contains(date) {
                self.effective_dates.push(date.clone());
            }
        }
        self.effective_dates.sort();
        if self.tier.is_none() {
            self.tier = other.tier.clone();
        }
        self.missing_model |= other.missing_model;
        self.missing_history |= other.missing_history;
        self.missing_cache_write |= other.missing_cache_write;
    }
}

static BUILT_IN: LazyLock<Table> = LazyLock::new(|| {
    parse(include_bytes!("prices.json")).expect("the prices of the program are valid")
});

fn valid_day(text: &str) -> bool {
    let day = text.as_bytes();
    day.len() == 10
        && day.iter().enumerate().all(|(i, c)| match i {
            4 | 7 => *c == b'-',
            _ => c.is_ascii_digit(),
        })
}

/// A table that makes sense, or nothing.
pub fn parse(text: &[u8]) -> Option<Table> {
    let table: Table = serde_json::from_slice(text).ok()?;
    let dated = valid_day(&table.checked);
    let fine = |price: f64| price.is_finite() && (0.0..10_000.0).contains(&price);
    let sound_rate = |r: &Rate| {
        valid_day(&r.from)
            && !r.tier.is_empty()
            && [r.input, r.cached, r.output].into_iter().all(fine)
            && r.cache_write.is_none_or(fine)
    };
    let sound = table.models.iter().all(|m| {
        !m.names.is_empty()
            && m.names.iter().all(|name| !name.is_empty())
            && [m.input, m.cached, m.output].into_iter().all(fine)
            && m.rates.iter().all(sound_rate)
    });
    let rate = table.yuan.is_finite() && (0.1..1000.0).contains(&table.yuan);
    (table.version == VERSION && dated && rate && sound && !table.models.is_empty())
        .then_some(table)
}

/// The newest table that is known: the saved one, unless the program has a later one.
pub fn table(root: &Path) -> Table {
    fs::read(root.join(FILE))
        .ok()
        .and_then(|text| parse(&text))
        .filter(|saved| saved.checked > BUILT_IN.checked)
        .unwrap_or_else(|| BUILT_IN.clone())
}

/// Keeps a table that was read, if it is newer than what is known. Tells whether it was.
pub fn keep(root: &Path, text: &[u8]) -> bool {
    let Some(new) = parse(text).filter(|new| new.checked > table(root).checked) else {
        return false;
    };
    let part = root.join("prices.json.tmp");
    serde_json::to_vec(&new).is_ok_and(|text| {
        fs::write(&part, text).is_ok() && fs::rename(&part, root.join(FILE)).is_ok()
    })
}

/// Formats Unix seconds as a UTC `YYYY-MM-DD` date string.
pub fn day_utc(at: i64) -> Option<String> {
    let dt = OffsetDateTime::from_unix_timestamp(at).ok()?;
    let (year, month, day) = (dt.year(), u8::from(dt.month()), dt.day());
    Some(format!("{year:04}-{month:02}-{day:02}"))
}

impl Table {
    fn find_model(&self, model: &str) -> Option<&Price> {
        // A level such as "-high" can follow the name.
        let is = |name: &String| {
            model
                .strip_prefix(name.as_str())
                .is_some_and(|rest| rest.is_empty() || rest.starts_with('-'))
        };
        self.models.iter().find(|m| m.names.iter().any(is))
    }

    /// What the tokens would have cost at the current flat list prices, or nothing when the
    /// model price isn't known.
    pub fn cost(&self, model: &str, input: u64, cached: u64, output: u64) -> Option<f64> {
        let price = self.find_model(model)?;
        #[allow(clippy::cast_precision_loss)]
        let part = |tokens: u64, price: f64| tokens as f64 * price;
        let sum =
            part(input, price.input) + part(cached, price.cached) + part(output, price.output);
        Some(sum / 1_000_000.0)
    }

    /// Prices tokens using the rate effective on the usage date and billing tier, and reports
    /// cache read savings alongside any missing pricing or cache-write inputs.
    pub fn quote(&self, item: &TokensInput<'_>) -> Quote {
        let Some(price) = self.find_model(item.model) else {
            return Quote {
                missing_model: true,
                ..Quote::default()
            };
        };
        let tier = if item.tier.is_empty() {
            STANDARD_TIER
        } else {
            item.tier
        };
        let (input_rate, cached_rate, output_rate, cache_write_rate, effective_from, matched_tier) =
            if price.rates.is_empty() {
                (
                    price.input,
                    price.cached,
                    price.output,
                    None,
                    self.checked.clone(),
                    STANDARD_TIER.to_owned(),
                )
            } else {
                let Some(day) = item.at.and_then(day_utc) else {
                    return Quote {
                        missing_history: true,
                        ..Quote::default()
                    };
                };
                let matched = price
                    .rates
                    .iter()
                    .filter(|r| r.tier == tier && r.from <= day)
                    .max_by(|a, b| a.from.cmp(&b.from));
                let Some(rate) = matched else {
                    return Quote {
                        missing_history: true,
                        ..Quote::default()
                    };
                };
                (
                    rate.input,
                    rate.cached,
                    rate.output,
                    rate.cache_write,
                    rate.from.clone(),
                    rate.tier.clone(),
                )
            };

        #[allow(clippy::cast_precision_loss)]
        let part = |tokens: u64, rate: f64| tokens as f64 * rate;
        let write_cost = match (item.cache_write, cache_write_rate) {
            (Some(tokens), Some(rate)) => part(tokens, rate),
            _ => 0.0,
        };
        let cost = (part(item.input, input_rate)
            + part(item.cached, cached_rate)
            + part(item.output, output_rate)
            + write_cost)
            / 1_000_000.0;
        let savings = part(item.cached, (input_rate - cached_rate).max(0.0)) / 1_000_000.0;
        let missing_cache_write = cache_write_rate.is_some_and(|w| w > 0.0)
            && item.cache_write.is_none()
            && (item.input + item.cached > 0);
        Quote {
            cost: Some(cost),
            cache_savings: Some(savings),
            effective_dates: vec![effective_from],
            tier: Some(matched_tier),
            missing_model: false,
            missing_history: false,
            missing_cache_write,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::{day_utc, parse, Quote, TokensInput, BUILT_IN, STANDARD_TIER};
    use time::format_description::well_known::Rfc3339;
    use time::OffsetDateTime;

    fn ts(iso: &str) -> i64 {
        OffsetDateTime::parse(iso, &Rfc3339)
            .expect("valid RFC3339 timestamp")
            .unix_timestamp()
    }

    #[test]
    fn parses_legacy_table_without_rates() {
        let raw = br#"{
            "version": 1,
            "checked": "2026-12-25",
            "yuan": 6.679,
            "models": [
                { "names": ["gemini-4-neon"], "input": 3, "cached": 0.15, "output": 15 }
            ]
        }"#;
        let table = parse(raw).expect("legacy table should parse");
        let q = table.quote(&TokensInput {
            model: "gemini-4-neon-high",
            tier: STANDARD_TIER,
            at: Some(ts("2026-12-26T12:00:00Z")),
            input: 1_000_000,
            cached: 1_000_000,
            cache_write: None,
            output: 1_000_000,
        });
        assert!((q.cost.unwrap() - 18.15).abs() < 1e-9);
        assert!((q.cache_savings.unwrap() - 2.85).abs() < 1e-9);
        assert_eq!(q.effective_dates, vec!["2026-12-25"]);
        assert!(!q.partly());
    }

    #[test]
    fn switches_rate_on_2027_01_12_and_discloses_missing_cache_write() {
        let before = BUILT_IN.quote(&TokensInput {
            model: "gemini-4-neon-high",
            tier: STANDARD_TIER,
            at: Some(ts("2027-01-11T23:59:00Z")),
            input: 1_000_000,
            cached: 2_000_000,
            cache_write: None,
            output: 0,
        });
        assert_eq!(before.effective_dates, vec!["2026-01-01"]);
        assert!(!before.missing_cache_write);
        assert!((before.cost.unwrap() - 3.30).abs() < 1e-9);
        assert!((before.cache_savings.unwrap() - 5.70).abs() < 1e-9);

        let after_missing = BUILT_IN.quote(&TokensInput {
            model: "gemini-4-neon-high",
            tier: STANDARD_TIER,
            at: Some(ts("2027-01-12T00:00:00Z")),
            input: 1_000_000,
            cached: 2_000_000,
            cache_write: None,
            output: 0,
        });
        assert_eq!(after_missing.effective_dates, vec!["2027-01-12"]);
        assert!(after_missing.missing_cache_write);
        assert!(after_missing.partly());
        assert!((after_missing.cost.unwrap() - 3.30).abs() < 1e-9);

        let after_recorded = BUILT_IN.quote(&TokensInput {
            model: "gemini-4-neon-high",
            tier: STANDARD_TIER,
            at: Some(ts("2027-01-12T00:00:00Z")),
            input: 1_000_000,
            cached: 0,
            cache_write: Some(1_000_000),
            output: 0,
        });
        assert!(!after_recorded.missing_cache_write);
        // 3.00 input + 3.75 (1.25x) cache write = 6.75
        assert!((after_recorded.cost.unwrap() - 6.75).abs() < 1e-9);
    }

    #[test]
    fn flags_missing_history_and_missing_model_separately() {
        let too_old = BUILT_IN.quote(&TokensInput {
            model: "gemini-4-neon",
            tier: STANDARD_TIER,
            at: Some(ts("2025-12-31T23:59:00Z")),
            input: 100_000,
            cached: 0,
            cache_write: None,
            output: 10_000,
        });
        assert!(too_old.missing_history);
        assert!(!too_old.missing_model);
        assert_eq!(too_old.cost, None);

        let unknown = BUILT_IN.quote(&TokensInput {
            model: "unknown-model-x",
            tier: STANDARD_TIER,
            at: Some(ts("2026-12-30T00:00:00Z")),
            input: 100_000,
            cached: 0,
            cache_write: None,
            output: 10_000,
        });
        assert!(unknown.missing_model);
        assert!(!unknown.missing_history);
        assert_eq!(unknown.cost, None);

        let bad_tier = BUILT_IN.quote(&TokensInput {
            model: "gemini-4-neon",
            tier: "batch",
            at: Some(ts("2026-12-30T00:00:00Z")),
            input: 100_000,
            cached: 0,
            cache_write: None,
            output: 10_000,
        });
        assert!(bad_tier.missing_history);
        assert_eq!(bad_tier.cost, None);
    }

    #[test]
    fn accumulates_quotes_across_rate_dates() {
        let q1 = BUILT_IN.quote(&TokensInput {
            model: "gemini-4-neon",
            tier: STANDARD_TIER,
            at: Some(ts("2027-01-11T12:00:00Z")),
            input: 1_000_000,
            cached: 0,
            cache_write: None,
            output: 0,
        });
        let q2 = BUILT_IN.quote(&TokensInput {
            model: "gemini-4-neon",
            tier: STANDARD_TIER,
            at: Some(ts("2027-01-12T12:00:00Z")),
            input: 1_000_000,
            cached: 1_000_000,
            cache_write: None,
            output: 0,
        });
        let mut total = Quote::default();
        total.add(&q1);
        total.add(&q2);
        assert_eq!(total.effective_dates, vec!["2026-01-01", "2027-01-12"]);
        assert!(total.missing_cache_write);
        assert!((total.cost.unwrap() - 6.15).abs() < 1e-9);
        assert!((total.cache_savings.unwrap() - 2.85).abs() < 1e-9);
        assert_eq!(
            day_utc(ts("2027-01-12T00:00:00Z")).as_deref(),
            Some("2027-01-12")
        );
    }
}
