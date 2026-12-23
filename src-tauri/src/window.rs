//! The main window. While the app only runs in the tray, the window is taken down
//! after a while, because the browser engine behind it uses most of the memory.

use std::sync::atomic::Ordering;
use std::time::Duration;

use tauri::{AppHandle, Manager, WebviewWindow, WebviewWindowBuilder};
use tauri_plugin_window_state::{AppHandleExt, StateFlags, WindowExt};

use crate::model::{Problem, Theme};
use crate::store::{publish, store};

const MAIN: &str = "main";
pub const STATE: StateFlags = StateFlags::SIZE
    .union(StateFlags::POSITION)
    .union(StateFlags::MAXIMIZED);
/// Smallest and largest size of the interface in percent.
pub const ZOOM: (u32, u32) = (75, 150);
/// Long enough that closing and opening again right away is instant.
const KEEP_HIDDEN: Duration = Duration::from_secs(60);

pub fn show(app: &AppHandle) {
    let handle = app.clone();
    // Windows are made on the main thread, one after another.
    let _ = app.run_on_main_thread(move || {
        let app = &handle;
        store(app).hides.fetch_add(1, Ordering::SeqCst);
        let window = match app.get_webview_window(MAIN) {
            Some(window) => window,
            None => match create(app) {
                Ok(window) => window,
                Err(e) => return eprintln!("Couldn't open the window: {e}"),
            },
        };
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    });
}

/// Hides the window when the user is in it, and brings it up otherwise.
pub fn toggle(app: &AppHandle) {
    let in_front = app.get_webview_window(MAIN).is_some_and(|window| {
        window.is_visible().unwrap_or(false)
            && window.is_focused().unwrap_or(false)
            && !window.is_minimized().unwrap_or(false)
    });
    if in_front {
        hide(app);
    } else {
        show(app);
    }
}

/// Shows the window with an explanation, for something that was started outside
/// of it.
pub fn explain(app: &AppHandle, problem: Problem) {
    *store(app).unexplained.lock().unwrap() = Some(problem);
    show(app);
    publish(app);
}

fn create(app: &AppHandle) -> tauri::Result<WebviewWindow> {
    let config = app
        .config()
        .app
        .windows
        .iter()
        .find(|window| window.label == MAIN)
        .ok_or(tauri::Error::WindowNotFound)?;
    let window = WebviewWindowBuilder::from_config(app, config)?.build()?;
    let _ = window.restore_state(STATE);
    apply_appearance(app);
    Ok(window)
}

/// Applies the size and the colours. The browser engine does both, so every
/// breakpoint and every colour in the interface follows, and so does the title bar.
pub fn apply_appearance(app: &AppHandle) {
    let (percent, theme) = {
        let store = store(app);
        let data = store.data();
        (data.settings.zoom, data.settings.theme)
    };
    app.set_theme(match theme {
        Theme::System => None,
        Theme::Light => Some(tauri::Theme::Light),
        Theme::Dark => Some(tauri::Theme::Dark),
    });
    let Some(window) = app.get_webview_window(MAIN) else {
        return;
    };
    let _ = window.set_zoom(f64::from(percent.clamp(ZOOM.0, ZOOM.1)) / 100.0);
    // Seen until the page is there. The same as --ground in styles.css.
    let _ = window.set_background_color(Some(match window.theme() {
        Ok(tauri::Theme::Dark) => tauri::window::Color(12, 26, 29, 255),
        _ => tauri::window::Color(238, 243, 243, 255),
    }));
}

/// Puts the window away instead of closing it.
pub fn hide(app: &AppHandle) {
    // The app may later be ended together with the computer, when there is no time
    // left to save.
    let _ = app.save_window_state(STATE);
    if let Some(window) = app.get_webview_window(MAIN) {
        let _ = window.hide();
    }
    let turn = store(app).hides.fetch_add(1, Ordering::SeqCst) + 1;
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        loop {
            tokio::time::sleep(KEEP_HIDDEN).await;
            let store = store(&app);
            if store.hides.load(Ordering::SeqCst) != turn {
                return;
            }
            // The user is in the browser and comes back to paste the code.
            if store.sign_in.lock().await.is_none() && !store.dialog_open.load(Ordering::SeqCst) {
                break;
            }
        }
        let handle = app.clone();
        let _ = app.run_on_main_thread(move || {
            // It may have been opened again since.
            if store(&handle).hides.load(Ordering::SeqCst) == turn {
                if let Some(window) = handle.get_webview_window(MAIN) {
                    let _ = window.destroy();
                }
            }
        });
    });
}
