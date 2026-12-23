//! The main window and the small one that stays in front. While the app only runs in the tray, the window is taken down
//! after a while, because the browser engine behind it uses most of the memory.

use std::sync::atomic::{AtomicU64, Ordering};
use std::time::Duration;

use tauri::{
    AppHandle, LogicalPosition, LogicalSize, Manager, PhysicalPosition, WebviewUrl, WebviewWindow,
    WebviewWindowBuilder,
};
use tauri_plugin_window_state::{AppHandleExt, StateFlags, WindowExt};

use crate::model::{Problem, Result, Theme};
use crate::store::{publish, store, update};

pub const MAIN: &str = "main";
pub const MINI: &str = "mini";
/// Of the small window, while the interface has its normal size.
const MINI_WIDTH: f64 = 230.0;
const MINI_HEIGHT: (f64, f64) = (40.0, 420.0);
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
    for window in [MAIN, MINI]
        .iter()
        .filter_map(|label| app.get_webview_window(label))
    {
        let _ = window.set_zoom(factor(percent));
        // Seen until the page is there. The same as --ground in styles.css.
        let _ = window.set_background_color(Some(match window.theme() {
            Ok(tauri::Theme::Dark) => tauri::window::Color(12, 26, 29, 255),
            _ => tauri::window::Color(238, 243, 243, 255),
        }));
    }
}

fn factor(percent: u32) -> f64 {
    f64::from(percent.clamp(ZOOM.0, ZOOM.1)) / 100.0
}

/// Opens or closes the small window, as the settings say.
pub fn follow_mini(app: &AppHandle) {
    let handle = app.clone();
    let _ = app.run_on_main_thread(move || {
        let app = &handle;
        let wanted = store(app).data().settings.mini_window;
        match app.get_webview_window(MINI) {
            Some(window) if !wanted => {
                // Remembers where it was.
                let _ = app.save_window_state(STATE);
                let _ = window.destroy();
            }
            None if wanted => {
                if let Err(e) = create_mini(app) {
                    eprintln!("Couldn't open the small window: {e}");
                }
            }
            _ => {}
        }
    });
}

pub fn turn_mini(app: &AppHandle, on: bool) -> Result<()> {
    update(app, |data| {
        data.settings.mini_window = on;
        Ok(())
    })?;
    follow_mini(app);
    Ok(())
}

fn create_mini(app: &AppHandle) -> tauri::Result<()> {
    let mut builder = WebviewWindowBuilder::new(app, MINI, WebviewUrl::default())
        .title("Antigravity Agent")
        .inner_size(MINI_WIDTH, MINI_HEIGHT.0)
        .decorations(false)
        .resizable(false)
        .maximizable(false)
        .minimizable(false)
        .always_on_top(true)
        .visible_on_all_workspaces(true)
        .skip_taskbar(true)
        // The user is typing somewhere else.
        .focused(false)
        .accept_first_mouse(true);
    // The upper right corner, until the user moves it.
    if let Ok(Some(screen)) = app.primary_monitor() {
        let area = screen.work_area();
        let corner: LogicalPosition<f64> = area.position.to_logical(screen.scale_factor());
        let size: LogicalSize<f64> = area.size.to_logical(screen.scale_factor());
        builder = builder.position(corner.x + size.width - MINI_WIDTH - 24.0, corner.y + 24.0);
    }
    builder.build()?;
    apply_appearance(app);
    Ok(())
}

/// Saves where the small window is, once it stays there. The app may later be ended
/// together with the computer, when there is no time left to save.
pub fn mini_moved(app: &AppHandle) {
    static MOVES: AtomicU64 = AtomicU64::new(0);
    let turn = MOVES.fetch_add(1, Ordering::SeqCst) + 1;
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(Duration::from_secs(1)).await;
        if MOVES.load(Ordering::SeqCst) == turn {
            let handle = app.clone();
            let _ = app.run_on_main_thread(move || {
                let _ = handle.save_window_state(STATE);
            });
        }
    });
}

/// Makes the small window as high as what is in it.
pub fn fit_mini(app: &AppHandle, height: f64) {
    let factor = factor(store(app).data().settings.zoom);
    if let Some(window) = app.get_webview_window(MINI) {
        let height = height.clamp(MINI_HEIGHT.0, MINI_HEIGHT.1);
        let size = LogicalSize::new(MINI_WIDTH * factor, height * factor);
        let position = grown_into_view(&window, size);
        let _ = window.set_size(size);
        if let Some(position) = position {
            let _ = window.set_position(position);
        }
    }
}

/// Where to move the window, if it fits the screen now and wouldn't with its new size.
fn grown_into_view(
    window: &WebviewWindow,
    size: LogicalSize<f64>,
) -> Option<PhysicalPosition<i32>> {
    let screen = window.current_monitor().ok()??;
    let area = screen.work_area();
    let (at, old) = (window.outer_position().ok()?, window.outer_size().ok()?);
    let new = size.to_physical::<u32>(screen.scale_factor());
    let along = |at: i32, old: u32, new: u32, start: i32, length: u32| {
        let end = start + length.cast_signed();
        let fits = |size: u32| at + size.cast_signed() <= end;
        if fits(old) && !fits(new) {
            (end - new.cast_signed()).max(start)
        } else {
            at
        }
    };
    let x = along(at.x, old.width, new.width, area.position.x, area.size.width);
    let y = along(
        at.y,
        old.height,
        new.height,
        area.position.y,
        area.size.height,
    );
    (x != at.x || y != at.y).then(|| PhysicalPosition::new(x, y))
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
