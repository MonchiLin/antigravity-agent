use tauri::image::Image;
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem, Submenu};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, PhysicalRect, Wry};

use crate::store::{core, shell, store};
use crate::window;
use antigravity_agent_core::lang::pick;
use antigravity_agent_core::model::Problem;
use antigravity_agent_core::talks::State;
use antigravity_agent_core::{accounts, desktop, switch, tasks};

const ID: &str = "main";
const NAME: &str = "Antigravity Agent";
const RECENT: usize = 6;
/// No keyboard shortcut.
const NONE: Option<&str> = None;

pub fn create(app: &AppHandle) -> tauri::Result<()> {
    let entries = entries(app);
    let mut tray = TrayIconBuilder::with_id(ID)
        .tooltip(NAME)
        .menu(&build(app, &entries)?)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| on_menu(app, event.id().as_ref()))
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                rect,
                ..
            } = event
            {
                let icon = PhysicalRect {
                    position: rect.position.to_physical(1.0),
                    size: rect.size.to_physical(1.0),
                };
                window::toggle_panel(tray.app_handle(), icon);
            }
        });
    if let Some(icon) = app.default_window_icon() {
        tray = tray.icon(icon.clone());
    }
    tray.build(app)?;
    *shell(app).tray_menu.lock().unwrap() = entries;
    Ok(())
}

/// Only replaces the menu when it reads differently, because that closes it for
/// a user who has it open.
pub fn rebuild(app: &AppHandle) {
    let handle = app.clone();
    // Menus belong to the main thread. Doing all of it there also keeps two
    // changes from getting in each other's way.
    let _ = app.run_on_main_thread(move || {
        let app = &handle;
        mark(app);
        #[cfg(target_os = "macos")]
        write(app);
        let entries = entries(app);
        if *shell(app).tray_menu.lock().unwrap() == entries {
            return;
        }
        if let (Some(tray), Ok(menu)) = (app.tray_by_id(ID), build(app, &entries)) {
            if tray.set_menu(Some(menu)).is_ok() {
                *shell(app).tray_menu.lock().unwrap() = entries;
            }
        }
    });
}

/// Writes the quota of the chosen account next to the icon.
#[cfg(target_os = "macos")]
fn write(app: &AppHandle) {
    let text = store(app).data().menu_bar();
    let mut shown = shell(app).tray_text.lock().unwrap();
    if *shown == text {
        return;
    }
    // Without a text it has to be empty, or the old one stays.
    let title = text.clone().unwrap_or_default();
    if app
        .tray_by_id(ID)
        .is_some_and(|tray| tray.set_title(Some(title)).is_ok())
    {
        *shown = text;
    }
}

/// Marks the icon while an account is nearly used up or needs the user, and says
/// which one.
fn mark(app: &AppHandle) {
    let mut lines = Vec::new();
    let mut urgent = false;
    let waits = pick(core(app), ["Waiting for you", "等你确认", "等你確認"]);
    {
        let store = store(app);
        let data = store.data();
        let tasks = store.tasks.lock().unwrap();
        let [first, last] = data.settings.levels();
        let count = tasks.iter().filter(|t| t.state == State::Waiting).count();
        if count > 0 {
            lines.push(format!("{waits}: {count}"));
        }
        for account in data.accounts.iter().filter(|a| !a.paused) {
            let left = account
                .quota
                .as_ref()
                .and_then(|q| q.without(&data.settings.hidden_models).lowest());
            if account
                .problem
                .as_ref()
                .is_some_and(|p| !["network", "proxy"].contains(&p.code.as_str()))
            {
                urgent = true;
                lines.push(format!("{}  !", account.name));
            } else if let Some(left) = left.filter(|left| *left < first) {
                urgent |= left < last;
                lines.push(format!("{}  {:.0}%", account.name, (left * 100.0).floor()));
            }
        }
    }
    let mark = (!lines.is_empty()).then_some(if urgent { RED } else { AMBER });
    // Windows cuts longer texts off, in the middle of a character if need be.
    let mut text = String::from(NAME);
    for line in lines {
        if text.encode_utf16().count() + line.encode_utf16().count() > 120 {
            text += "\n…";
            break;
        }
        text = text + "\n" + &line;
    }
    let state = shell(app);
    let mut shown = state.tray_mark.lock().unwrap();
    if *shown == Some((mark, text.clone())) {
        return;
    }
    let (Some(tray), Some(icon)) = (app.tray_by_id(ID), app.default_window_icon()) else {
        return;
    };
    let icon = match mark {
        Some(colour) => dotted(icon, colour),
        None => icon.clone().to_owned(),
    };
    if tray.set_icon(Some(icon)).is_ok() {
        let _ = tray.set_tooltip(Some(&text));
        *shown = Some((mark, text));
    }
}

const RED: [u8; 3] = [226, 74, 58];
const AMBER: [u8; 3] = [240, 170, 40];

/// The icon with a dot in the corner. A white ring keeps the dot visible on any
/// background.
fn dotted(icon: &Image, colour: [u8; 3]) -> Image<'static> {
    let (width, height) = (icon.width(), icon.height());
    let mut pixels = icon.rgba().to_vec();
    let size = width.min(height) as f32;
    let (radius, ring) = (size * 0.23, size * 0.05);
    let middle = (width as f32 - radius - ring, height as f32 - radius - ring);
    for y in 0..height {
        for x in 0..width {
            let distance = (x as f32 + 0.5 - middle.0).hypot(y as f32 + 0.5 - middle.1);
            // How much of the pixel each circle covers, which smooths the edge.
            let whole = (radius + ring - distance + 0.5).clamp(0.0, 1.0);
            let inner = (radius - distance + 0.5).clamp(0.0, 1.0);
            if whole == 0.0 {
                continue;
            }
            let pixel = &mut pixels[((y * width + x) * 4) as usize..][..4];
            for (value, colour) in pixel.iter_mut().zip(colour) {
                let dot = 255.0 + (f32::from(colour) - 255.0) * inner;
                *value = (f32::from(*value) + (dot - f32::from(*value)) * whole) as u8;
            }
            pixel[3] = (f32::from(pixel[3]) + (255.0 - f32::from(pixel[3])) * whole) as u8;
        }
    }
    Image::new_owned(pixels, width, height)
}

#[derive(Debug, Clone, PartialEq)]
pub enum Entry {
    Item {
        id: String,
        label: String,
        enabled: bool,
    },
    /// A label that opens a menu of its own.
    More(String, Vec<Entry>),
    Line,
}

fn item(id: impl Into<String>, label: impl Into<String>) -> Entry {
    Entry::Item {
        id: id.into(),
        label: label.into(),
        enabled: true,
    }
}

fn entries(app: &AppHandle) -> Vec<Entry> {
    let store = store(app);
    let data = store.data().clone();
    let running = store.running.lock().unwrap().clone();
    let has_app = desktop::find(data.settings.app_path.as_deref(), &store.real_home).is_some();
    let waits = pick(core(app), ["Waiting for you", "等你确认", "等你確認"]);
    let [show, refresh, quit, open_app, close_app, is_running, mini, no_mini] = pick(
        core(app),
        [
            [
                "Open window",
                "Refresh quota",
                "Quit",
                "Open Antigravity",
                "Close Antigravity",
                "running",
                "Show mini window",
                "Hide mini window",
            ],
            [
                "打开主窗口",
                "刷新额度",
                "退出",
                "打开 Antigravity",
                "关闭 Antigravity",
                "正在运行",
                "显示小窗",
                "关闭小窗",
            ],
            [
                "開啟主視窗",
                "重新整理額度",
                "結束",
                "開啟 Antigravity",
                "關閉 Antigravity",
                "正在執行",
                "顯示小窗",
                "關閉小窗",
            ],
        ],
    );

    let mut entries = Vec::new();
    let tasks = store.tasks.lock().unwrap().clone();
    let waiting: Vec<_> = tasks
        .iter()
        .filter(|t| t.state == State::Waiting)
        .take(RECENT)
        .collect();
    for task in &waiting {
        let title = task.title.lines().next().unwrap_or_default().trim();
        let account = data.accounts.iter().find(|a| a.id == task.account_id);
        let name = account.map_or("", |a| a.name.as_str());
        // Others may see the menu, as they may see a notification.
        let about = if title.is_empty() || data.settings.hide_private {
            name.to_owned()
        } else {
            let short: String = title.chars().take(40).collect();
            format!("{short} · {name}")
        };
        entries.push(item(
            format!("task:{}:{}", task.account_id, task.id),
            format!("{waits}: {about}"),
        ));
    }
    if !waiting.is_empty() {
        entries.push(Entry::Line);
    }
    for account in data.accounts.iter().filter(|a| !a.paused) {
        let left = match (
            &account.problem,
            account
                .quota
                .as_ref()
                .and_then(|q| q.without(&data.settings.hidden_models).lowest()),
        ) {
            (Some(_), _) => "!".to_owned(),
            (None, Some(left)) => format!("{:.0}%", (left * 100.0).floor()),
            (None, None) => "–".to_owned(),
        };
        let open = running.contains(&account.id);
        let mut label = format!("{}  {left}", account.name);
        if open {
            label += &format!("  · {is_running}");
        }
        if !has_app {
            entries.push(item(format!("account:{}", account.id), label));
            continue;
        }
        let signed_out = account.problem.as_ref().is_some_and(Problem::needs_sign_in);
        let mut more = vec![Entry::Item {
            id: format!("app:{}", account.id),
            label: open_app.to_owned(),
            enabled: !signed_out,
        }];
        if open {
            more.push(item(format!("close:{}", account.id), close_app));
        }
        entries.push(Entry::More(label, more));
    }
    if !entries.is_empty() {
        entries.push(Entry::Line);
    }

    let mut projects: Vec<_> = data
        .projects
        .iter()
        .filter(|p| p.account_id.is_some() && p.last_opened_at.is_some())
        .collect();
    projects.sort_by_key(|p| std::cmp::Reverse(p.last_opened_at));
    let has_projects = !projects.is_empty();
    for project in projects.into_iter().take(RECENT) {
        let account = data
            .accounts
            .iter()
            .find(|a| Some(&a.id) == project.account_id.as_ref());
        let label = format!("{} · {}", project.name, account.map_or("", |a| &a.name));
        entries.push(item(format!("project:{}", project.id), label));
    }
    if has_projects {
        entries.push(Entry::Line);
    }
    entries.extend([
        item("show", show),
        if data.settings.mini_window {
            item("mini:off", no_mini)
        } else {
            item("mini:on", mini)
        },
        item("refresh", refresh),
        Entry::Line,
        item("quit", quit),
    ]);
    entries
}

fn build(app: &AppHandle, entries: &[Entry]) -> tauri::Result<Menu<Wry>> {
    let menu = Menu::new(app)?;
    for entry in entries {
        match entry {
            Entry::Item { id, label, enabled } => {
                menu.append(&MenuItem::with_id(app, id, plain(label), *enabled, NONE)?)?;
            }
            Entry::Line => menu.append(&PredefinedMenuItem::separator(app)?)?,
            Entry::More(label, more) => {
                let submenu = Submenu::new(app, plain(label), true)?;
                for entry in more {
                    if let Entry::Item { id, label, enabled } = entry {
                        submenu.append(&MenuItem::with_id(
                            app,
                            id,
                            plain(label),
                            *enabled,
                            NONE,
                        )?)?;
                    }
                }
                menu.append(&submenu)?;
            }
        }
    }
    Ok(menu)
}

/// Menus underline the letter after "&", which names can contain.
fn plain(label: &str) -> String {
    label.replace('&', "&&")
}

/// Leads to the terminal of a waiting task, or to the window when it can't be found.
async fn show_task(app: &AppHandle, task: &str) {
    let found = match task.split_once(':') {
        Some((account, id)) => tasks::show(core(app), account, id).await,
        None => false,
    };
    if !found {
        window::show(app);
    }
}

fn on_menu(app: &AppHandle, id: &str) {
    let (app, id) = (app.clone(), id.to_owned());
    tauri::async_runtime::spawn(async move {
        let result = match id.split_once(':') {
            Some(("task", task)) => {
                show_task(&app, task).await;
                Ok(())
            }
            Some(("project", id)) => switch::open_project(core(&app), id, None).await.map(drop),
            Some(("app", id)) => desktop::open(core(&app), id),
            Some(("close", id)) => desktop::close(core(&app), id).await,
            Some(("mini", on)) => window::turn_mini(&app, on == "on"),
            _ => match id.as_str() {
                "refresh" => {
                    accounts::refresh_all(core(&app)).await;
                    Ok(())
                }
                "quit" => {
                    antigravity_agent_core::again::quit(store(&app));
                    app.exit(0);
                    Ok(())
                }
                _ => {
                    window::show(&app);
                    Ok(())
                }
            },
        };
        if let Err(problem) = result {
            window::explain(&app, problem);
        }
    });
}
