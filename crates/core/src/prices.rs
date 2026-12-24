//! What the models cost with an API key, in US dollars for a million tokens.
//! <https://ai.google.dev/gemini-api/docs/pricing>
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
//!
//! The table is part of the program. The app also reads the one on the main branch now
//! and then, so a new price doesn't have to wait for a release, and keeps it in a file.

use std::fs;
use std::path::Path;
use std::sync::LazyLock;

use serde::{Deserialize, Serialize};

/// Where the newest table is.
pub const SOURCE: &str = "https://raw.githubusercontent.com/MonchiLin/antigravity-agent/master/crates/core/src/prices.json";
const FILE: &str = "prices.json";
/// Goes up when the table changes in a way that this program wouldn't understand.
const VERSION: u32 = 1;
/// The table is small, so anything longer isn't it.
pub const MOST: usize = 100_000;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Table {
    version: u32,
    /// The day on which the prices were looked at, such as "2026-12-24".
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
}

static BUILT_IN: LazyLock<Table> = LazyLock::new(|| {
    parse(include_bytes!("prices.json")).expect("the prices of the program are valid")
});

/// A table that makes sense, or nothing.
pub fn parse(text: &[u8]) -> Option<Table> {
    let table: Table = serde_json::from_slice(text).ok()?;
    let day = table.checked.as_bytes();
    let dated = day.len() == 10
        && day.iter().enumerate().all(|(i, c)| match i {
            4 | 7 => *c == b'-',
            _ => c.is_ascii_digit(),
        });
    let fine = |price: f64| price.is_finite() && (0.0..10_000.0).contains(&price);
    let sound = table.models.iter().all(|m| {
        !m.names.is_empty()
            && m.names.iter().all(|name| !name.is_empty())
            && [m.input, m.cached, m.output].into_iter().all(fine)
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

impl Table {
    /// What the tokens would have cost, or nothing when the price isn't known.
    pub fn cost(&self, model: &str, input: u64, cached: u64, output: u64) -> Option<f64> {
        // A level such as "-high" can follow the name.
        let is = |name: &String| {
            model
                .strip_prefix(name.as_str())
                .is_some_and(|rest| rest.is_empty() || rest.starts_with('-'))
        };
        let price = self.models.iter().find(|m| m.names.iter().any(is))?;
        #[allow(clippy::cast_precision_loss)]
        let part = |tokens: u64, price: f64| tokens as f64 * price;
        let sum =
            part(input, price.input) + part(cached, price.cached) + part(output, price.output);
        Some(sum / 1_000_000.0)
    }
}
