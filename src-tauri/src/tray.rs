use tauri::menu::{Menu, MenuItem, PredefinedMenuItem, Submenu};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, Wry};

use crate::lang::pick;
use crate::store::store;
use crate::{accounts, desktop, switch};

const ID: &str = "main";
const RECENT: usize = 6;
/// No keyboard shortcut.
const NONE: Option<&str> = None;

pub fn create(app: &AppHandle) -> tauri::Result<()> {
    let entries = entries(app);
    let mut tray = TrayIconBuilder::with_id(ID)
        .tooltip("Antigravity Agent")
        .menu(&build(app, &entries)?)
        .show_menu_on_left_click(cfg!(target_os = "macos"))
        .on_menu_event(|app, event| on_menu(app, event.id().as_ref()))
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                if !cfg!(target_os = "macos") {
                    show_window(tray.app_handle());
                }
            }
        });
    if let Some(icon) = app.default_window_icon() {
        tray = tray.icon(icon.clone());
    }
    tray.build(app)?;
    *store(app).tray_menu.lock().unwrap() = entries;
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
        let entries = entries(app);
        if *store(app).tray_menu.lock().unwrap() == entries {
            return;
        }
        if let (Some(tray), Ok(menu)) = (app.tray_by_id(ID), build(app, &entries)) {
            if tray.set_menu(Some(menu)).is_ok() {
                *store(app).tray_menu.lock().unwrap() = entries;
            }
        }
    });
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
    let [show, refresh, quit, open_app, close_app, is_running] = pick(
        app,
        [
            [
                "Open window",
                "Refresh quota",
                "Quit",
                "Open Antigravity",
                "Close Antigravity",
                "running",
            ],
            [
                "打开主窗口",
                "刷新额度",
                "退出",
                "打开 Antigravity",
                "关闭 Antigravity",
                "正在运行",
            ],
            [
                "開啟主視窗",
                "重新整理額度",
                "結束",
                "開啟 Antigravity",
                "關閉 Antigravity",
                "正在執行",
            ],
        ],
    );

    let mut entries = Vec::new();
    for account in &data.accounts {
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
        let signed_out = account
            .problem
            .as_ref()
            .is_some_and(|p| p.code == "signed_out");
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
    if !data.accounts.is_empty() {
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

fn on_menu(app: &AppHandle, id: &str) {
    let (app, id) = (app.clone(), id.to_owned());
    tauri::async_runtime::spawn(async move {
        let result = match id.split_once(':') {
            Some(("project", id)) => switch::open_project(&app, id).await,
            Some(("app", id)) => desktop::open(&app, id),
            Some(("close", id)) => desktop::close(&app, id).await,
            _ => match id.as_str() {
                "refresh" => {
                    accounts::refresh_all(&app).await;
                    Ok(())
                }
                "quit" => {
                    app.exit(0);
                    Ok(())
                }
                _ => {
                    show_window(&app);
                    Ok(())
                }
            },
        };
        if let Err(problem) = result {
            show_window(&app);
            let _ = app.emit("problem", problem);
        }
    });
}

pub fn show_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}
