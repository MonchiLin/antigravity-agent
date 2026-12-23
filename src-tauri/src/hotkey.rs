//! One key combination that shows or hides the window from any program.

use tauri::{AppHandle, Manager};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};

use crate::model::{Problem, Result};
use crate::store::store;
use crate::window;

/// Uses this combination from now on, or none.
pub fn set(app: &AppHandle, keys: Option<&str>) -> Result<()> {
    let wanted = keys.map(parse).transpose()?;
    let shortcuts = app.global_shortcut();
    let _ = shortcuts.unregister_all();
    let Some(wanted) = wanted else {
        return Ok(());
    };
    shortcuts
        .on_shortcut(wanted, |app, _, event| {
            if event.state == ShortcutState::Pressed {
                window::toggle(app);
            }
        })
        .map_err(|e| Problem::with("hotkey_taken", e))
}

/// At start. The combination may have been taken by another program since.
pub fn restore(app: &AppHandle) {
    let keys = store(app).data().settings.hotkey.clone();
    if let Some(keys) = keys {
        if let Err(problem) = set(app, Some(&keys)) {
            *app.state::<crate::store::Store>()
                .unexplained
                .lock()
                .unwrap() = Some(problem);
        }
    }
}

fn parse(keys: &str) -> Result<Shortcut> {
    let shortcut: Shortcut = keys.parse().map_err(|_| Problem::new("hotkey_invalid"))?;
    // A single key, or one with only Shift, would be missing everywhere else.
    if !shortcut
        .mods
        .intersects(Modifiers::CONTROL | Modifiers::ALT | Modifiers::SUPER)
    {
        return Err(Problem::new("hotkey_invalid"));
    }
    Ok(shortcut)
}
