//! The main window and the small one that stays in front. While the app only runs in the tray, the window is taken down
//! after a while, because the browser engine behind it uses most of the memory.

use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use tauri::{
    AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, PhysicalPosition, PhysicalRect,
    PhysicalSize, WebviewUrl, WebviewWindow, WebviewWindowBuilder,
};
use tauri_plugin_window_state::{AppHandleExt, StateFlags, WindowExt};

use crate::store::{core, publish, shell, store, update};
use antigravity_agent_core::core::Goal;
use antigravity_agent_core::model::{Problem, Result, Theme};
use antigravity_agent_core::tasks;

pub const MAIN: &str = "main";
pub const MINI: &str = "mini";
pub const PANEL: &str = "panel";
/// Of the small window, while the interface has its normal size.
const MINI_WIDTH: f64 = 230.0;
const MINI_HEIGHT: (f64, f64) = (40.0, 420.0);
/// Of the panel next to the tray icon.
const PANEL_WIDTH: f64 = 340.0;
const PANEL_HEIGHT: (f64, f64) = (120.0, 680.0);
const PANEL_GAP: f64 = 8.0;
/// The click that opens the panel also takes the focus from it, and must not open it
/// again.
const SAME_CLICK: Duration = Duration::from_millis(250);
/// Windows gives the focus back to the hidden icons right after a click on one of them.
/// The user can't have left the panel that soon.
const SETTLING: Duration = Duration::from_millis(500);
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
        shell(app).hides.fetch_add(1, Ordering::SeqCst);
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

/// Leads to what a notification is about: the terminal of a task if it can be found, or
/// else the page about it.
pub fn reach(app: &AppHandle, goal: Goal) {
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        if let Goal::Task { account_id, id } = &goal {
            if tasks::show(core(&app), account_id, id).await {
                return;
            }
        }
        *shell(&app).goal.lock().unwrap() = Some(goal);
        show(&app);
        // A window that is only made now asks by itself.
        let _ = app.emit_to(MAIN, "goal", ());
    });
}

/// Whether the user looks at the app. The small window is always in front, and only shows
/// the numbers, so it doesn't count: it would be the same as never.
pub fn in_sight(app: &AppHandle) -> bool {
    [MAIN, PANEL]
        .iter()
        .filter_map(|label| app.get_webview_window(label))
        .any(|window| window.is_focused().unwrap_or(false))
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
    for window in [MAIN, MINI, PANEL]
        .iter()
        .filter_map(|label| app.get_webview_window(label))
    {
        let _ = window.set_zoom(factor(percent));
        // Seen until the page is there. The same as --ui-ground in packages/ui.
        let _ = window.set_background_color(Some(match window.theme() {
            Ok(tauri::Theme::Dark) => tauri::window::Color(11, 14, 15, 255),
            _ => tauri::window::Color(238, 241, 241, 255),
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

/// The tray icon the panel belongs to, and when the panel went away.
static ICON: Mutex<Option<PhysicalRect<i32, u32>>> = Mutex::new(None);
static CLOSED: Mutex<Option<Instant>> = Mutex::new(None);
static OPENED: Mutex<Option<Instant>> = Mutex::new(None);

/// Opens the panel next to the tray icon, or closes it. On the main thread only.
pub fn toggle_panel(app: &AppHandle, icon: PhysicalRect<i32, u32>) {
    let just_closed = CLOSED
        .lock()
        .unwrap()
        .is_some_and(|at| at.elapsed() < SAME_CLICK);
    if just_closed {
        return;
    }
    *ICON.lock().unwrap() = Some(icon);
    let window = match app.get_webview_window(PANEL) {
        Some(window) if window.is_visible().unwrap_or(false) => return close_panel(app),
        Some(window) => window,
        None => match create_panel(app) {
            Ok(window) => window,
            Err(e) => {
                eprintln!("Couldn't open the panel: {e}");
                return show(app);
            }
        },
    };
    place_panel(&window, None);
    *OPENED.lock().unwrap() = Some(Instant::now());
    let _ = window.show();
    let _ = window.set_focus();
}

/// The focus went elsewhere, so the user is done with the panel.
pub fn leave_panel(app: &AppHandle) {
    let settling = OPENED
        .lock()
        .unwrap()
        .is_some_and(|at| at.elapsed() < SETTLING);
    if !settling {
        return close_panel(app);
    }
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(Duration::from_millis(60)).await;
        let handle = app.clone();
        let _ = app.run_on_main_thread(move || {
            let window = handle.get_webview_window(PANEL);
            if let Some(window) = window.filter(|w| w.is_visible().unwrap_or(false)) {
                let _ = window.set_focus();
            }
        });
    });
}

fn create_panel(app: &AppHandle) -> tauri::Result<WebviewWindow> {
    let window = WebviewWindowBuilder::new(app, PANEL, WebviewUrl::default())
        .title("Antigravity Agent")
        .inner_size(PANEL_WIDTH, PANEL_HEIGHT.0)
        .decorations(false)
        .resizable(false)
        .maximizable(false)
        .minimizable(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .visible(false)
        .build()?;
    apply_appearance(app);
    Ok(window)
}

/// The panel is gone at once. Its window follows after a while, as the main one does.
pub fn close_panel(app: &AppHandle) {
    let Some(window) = app.get_webview_window(PANEL) else {
        return;
    };
    let closed = Instant::now();
    *CLOSED.lock().unwrap() = Some(closed);
    let _ = window.hide();
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(KEEP_HIDDEN).await;
        let handle = app.clone();
        let _ = app.run_on_main_thread(move || {
            let window = handle.get_webview_window(PANEL);
            let unused = *CLOSED.lock().unwrap() == Some(closed);
            if let Some(window) = window.filter(|w| unused && !w.is_visible().unwrap_or(true)) {
                let _ = window.destroy();
            }
        });
    });
}

/// Makes the panel as high as what is in it.
pub fn fit_panel(app: &AppHandle, height: f64) {
    if let Some(window) = app.get_webview_window(PANEL) {
        place_panel(&window, Some(height));
    }
}

/// Puts the panel next to the icon, on the side where the screen has room.
fn place_panel(window: &WebviewWindow, height: Option<f64>) {
    let Some(icon) = *ICON.lock().unwrap() else {
        return;
    };
    let (x, y) = (f64::from(icon.position.x), f64::from(icon.position.y));
    let Some(screen) = window
        .monitor_from_point(x, y)
        .ok()
        .flatten()
        .or_else(|| window.primary_monitor().ok().flatten())
    else {
        return;
    };
    let scale = screen.scale_factor();
    let zoom = factor(store(window.app_handle()).data().settings.zoom);
    let gap = PANEL_GAP * scale;
    let area = screen.work_area();
    let (left, top) = (f64::from(area.position.x), f64::from(area.position.y));
    let (right, bottom) = (
        left + f64::from(area.size.width),
        top + f64::from(area.size.height),
    );
    let width = PANEL_WIDTH * zoom * scale;
    let height = match height {
        Some(height) => height.clamp(PANEL_HEIGHT.0, PANEL_HEIGHT.1) * zoom * scale,
        None => window
            .inner_size()
            .map_or(PANEL_HEIGHT.0 * scale, |s| f64::from(s.height)),
    }
    .min(bottom - top - 2.0 * gap);
    let middle = x + f64::from(icon.size.width) / 2.0;
    let at_x = (middle - width / 2.0).clamp(left + gap, (right - width - gap).max(left + gap));
    // The bar with the icons is at the top on macOS and mostly at the bottom on Windows.
    let at_y = if y + f64::from(icon.size.height) / 2.0 < (top + bottom) / 2.0 {
        (y + f64::from(icon.size.height)).max(top) + gap
    } else {
        y.min(bottom) - height - gap
    };
    let _ = window.set_size(PhysicalSize::new(
        width.round() as u32,
        height.round() as u32,
    ));
    let _ = window.set_position(PhysicalPosition::new(
        at_x.round() as i32,
        at_y.max(top).round() as i32,
    ));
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
    let turn = shell(app).hides.fetch_add(1, Ordering::SeqCst) + 1;
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        loop {
            tokio::time::sleep(KEEP_HIDDEN).await;
            let shell = shell(&app);
            if shell.hides.load(Ordering::SeqCst) != turn {
                return;
            }
            // The user is in the browser and comes back to paste the code.
            if store(&app).sign_in.lock().await.is_none()
                && !shell.dialog_open.load(Ordering::SeqCst)
            {
                break;
            }
        }
        let handle = app.clone();
        let _ = app.run_on_main_thread(move || {
            // It may have been opened again since.
            if shell(&handle).hides.load(Ordering::SeqCst) == turn {
                if let Some(window) = handle.get_webview_window(MAIN) {
                    let _ = window.destroy();
                }
            }
        });
    });
}
