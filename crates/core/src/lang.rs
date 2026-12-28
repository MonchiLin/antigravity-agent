//! The texts shown outside the window: notifications, the tray, and what terminals say. They
//! are in `crates/core/locales`. The window has its own in `apps/desktop/src/locales`, and
//! `i18n.ts` chooses the language in the same way.

use std::collections::HashMap;
use std::sync::LazyLock;

use crate::core::Core;

type Texts = HashMap<String, String>;

/// To add a language, list its file here, and its name in `apps/desktop/src/locales.ts`.
/// English comes first, and stands in for texts another language doesn't have yet.
static LOCALES: LazyLock<Vec<(&str, Texts)>> = LazyLock::new(|| {
    [
        ("en", include_str!("../locales/en.json")),
        ("es", include_str!("../locales/es.json")),
        ("id", include_str!("../locales/id.json")),
        ("pt-BR", include_str!("../locales/pt-BR.json")),
        ("ja", include_str!("../locales/ja.json")),
        ("ko", include_str!("../locales/ko.json")),
        ("zh-CN", include_str!("../locales/zh-CN.json")),
        ("zh-TW", include_str!("../locales/zh-TW.json")),
    ]
    .into_iter()
    .map(|(id, file)| (id, serde_json::from_str(file).unwrap_or_default()))
    .collect()
});

/// A text in the user's language, with the values in place of their names in braces.
/// `npm run build` checks that every text used here exists.
pub fn text(app: &Core, key: &str, values: &[(&str, &str)]) -> String {
    let saved = app.store().data().settings.language.clone();
    let id = choose(
        saved
            .or_else(sys_locale::get_locale)
            .as_deref()
            .unwrap_or_default(),
    );
    let find = |id: &str| LOCALES.iter().find(|(known, _)| *known == id)?.1.get(key);
    fill(
        find(id).or_else(|| find("en")).map_or(key, String::as_str),
        values,
    )
}

/// Goes through the text once, so that braces in a value stay as they are.
fn fill(text: &str, values: &[(&str, &str)]) -> String {
    let mut filled = String::new();
    let mut rest = text;
    while let Some((before, after)) = rest.split_once('{') {
        filled += before;
        let Some((name, after)) = after.split_once('}') else {
            rest = &rest[before.len()..];
            break;
        };
        filled += values
            .iter()
            .find(|(known, _)| *known == name)
            .map_or("", |(_, value)| value);
        rest = after;
    }
    filled + rest
}

/// The language that fits best. For Chinese the script counts more than the region:
/// zh-Hans-HK is Simplified, zh-HK is Traditional.
fn choose(wanted: &str) -> &'static str {
    let wanted = wanted.to_lowercase().replace('_', "-");
    let parts: Vec<&str> = wanted.split(['-', '.', '@']).collect();
    let has = |names: &[&str]| parts.iter().any(|part| names.contains(part));
    if parts[0] == "zh" {
        let traditional = has(&["hant"]) || (!has(&["hans"]) && has(&["tw", "hk", "mo"]));
        return if traditional { "zh-TW" } else { "zh-CN" };
    }
    let same = |id: &&str| id.to_lowercase() == wanted;
    let alike = |id: &&str| id.split('-').next() == Some(parts[0]);
    let ids = || LOCALES.iter().map(|(id, _)| *id);
    ids()
        .find(same)
        .or_else(|| ids().find(alike))
        .unwrap_or("en")
}
