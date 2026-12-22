//! Picks the language of texts shown outside the window. The window has its own
//! in `src/i18n.ts`, which decides in the same way.

use tauri::AppHandle;

use crate::store::store;

/// The text for the chosen language, out of English, Simplified and Traditional
/// Chinese.
pub fn pick<T>(app: &AppHandle, texts: [T; 3]) -> T {
    let language = store(app)
        .data()
        .settings
        .language
        .clone()
        .or_else(sys_locale::get_locale)
        .unwrap_or_default()
        .to_lowercase();
    let [english, simplified, traditional] = texts;
    if !language.starts_with("zh") {
        english
    } else if ["hant", "tw", "hk", "mo"]
        .iter()
        .any(|p| language.contains(p))
    {
        traditional
    } else {
        simplified
    }
}
