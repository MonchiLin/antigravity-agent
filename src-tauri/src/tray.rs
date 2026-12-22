use tauri::menu::{Menu, MenuBuilder, MenuItemBuilder};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Manager, Wry};

use crate::lang::pick;
use crate::store::store;
use crate::{accounts, switch};

const ID: &str = "main";
const RECENT: usize = 6;

pub fn create(app: &AppHandle) -> tauri::Result<()> {
    let mut tray = TrayIconBuilder::with_id(ID)
        .tooltip("Antigravity Agent")
        .menu(&menu(app)?)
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
    Ok(())
}

pub fn rebuild(app: &AppHandle) {
    if let (Some(tray), Ok(menu)) = (app.tray_by_id(ID), menu(app)) {
        let _ = tray.set_menu(Some(menu));
    }
}

fn menu(app: &AppHandle) -> tauri::Result<Menu<Wry>> {
    let data = store(app).data().clone();
    let [show, refresh, quit] = pick(
        app,
        [
            ["Open window", "Refresh quota", "Quit"],
            ["打开主窗口", "刷新额度", "退出"],
            ["開啟主視窗", "重新整理額度", "結束"],
        ],
    );
    let mut builder = MenuBuilder::new(app);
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
        let item = MenuItemBuilder::with_id(
            format!("account:{}", account.id),
            format!("{}  {left}", account.name),
        );
        builder = builder.item(&item.build(app)?);
    }
    if !data.accounts.is_empty() {
        builder = builder.separator();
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
        builder = builder
            .item(&MenuItemBuilder::with_id(format!("project:{}", project.id), label).build(app)?);
    }
    if has_projects {
        builder = builder.separator();
    }
    builder
        .text("show", show)
        .text("refresh", refresh)
        .separator()
        .text("quit", quit)
        .build()
}

fn on_menu(app: &AppHandle, id: &str) {
    if let Some(project) = id.strip_prefix("project:") {
        let (app, project) = (app.clone(), project.to_owned());
        tauri::async_runtime::spawn(async move {
            // The window explains what is missing when the project can't open.
            if switch::open_project(&app, &project).await.is_err() {
                show_window(&app);
            }
        });
        return;
    }
    match id {
        "refresh" => {
            let app = app.clone();
            tauri::async_runtime::spawn(async move { accounts::refresh_all(&app).await });
        }
        "quit" => app.exit(0),
        _ => show_window(app),
    }
}

pub fn show_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}
