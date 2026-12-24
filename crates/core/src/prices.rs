//! What the models cost with an API key, in US dollars for a million tokens. The same
//! table as in the window, which reads the same file.
//! <https://ai.google.dev/gemini-api/docs/pricing>
//! <https://platform.claude.com/docs/en/about-claude/pricing>
//!
//! Only models whose price is known for sure. The orchestrators mix several models, and
//! the transcripts don't say how much each one did.

use std::sync::LazyLock;

use serde::Deserialize;

#[derive(Deserialize)]
struct Table {
    models: Vec<Price>,
}

#[derive(Deserialize)]
struct Price {
    names: Vec<String>,
    input: f64,
    cached: f64,
    output: f64,
}

static TABLE: LazyLock<Table> = LazyLock::new(|| {
    serde_json::from_str(include_str!("prices.json")).expect("the prices are valid")
});

/// What the tokens would have cost, or nothing when the price isn't known.
pub fn cost(model: &str, input: u64, cached: u64, output: u64) -> Option<f64> {
    // A level such as "-high" can follow the name.
    let is = |name: &String| {
        model
            .strip_prefix(name.as_str())
            .is_some_and(|rest| rest.is_empty() || rest.starts_with('-'))
    };
    let price = TABLE
        .models
        .iter()
        .find(|price| price.names.iter().any(is))?;
    #[allow(clippy::cast_precision_loss)]
    let part = |tokens: u64, price: f64| tokens as f64 * price;
    let sum = part(input, price.input) + part(cached, price.cached) + part(output, price.output);
    Some(sum / 1_000_000.0)
}
