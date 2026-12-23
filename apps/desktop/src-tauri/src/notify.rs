//! Shows notifications of the system.

use tauri::AppHandle;

use crate::window;

/// Clicking the notification brings up the window.
#[cfg(windows)]
pub fn show(app: &AppHandle, title: String, body: String) {
    use tauri_winrt_notification::Toast;

    // Windows only shows notifications of installed programs.
    let id = if cfg!(debug_assertions) {
        Toast::POWERSHELL_APP_ID.to_owned()
    } else {
        app.config().identifier.clone()
    };
    let app = app.clone();
    let _ = Toast::new(&id)
        .title(&title)
        .text1(&body)
        .on_activated(move |_| {
            window::show(&app);
            Ok(())
        })
        .show();
}

#[cfg(not(windows))]
pub fn show(app: &AppHandle, title: String, body: String) {
    let app = app.clone();
    // Waits for the click.
    std::thread::spawn(move || {
        // Only works from the app bundle, not with `tauri dev`.
        #[cfg(target_os = "macos")]
        let _ = notify_rust::set_application(&app.config().identifier);
        let mut notification = notify_rust::Notification::new();
        notification.summary(&title).body(&body);
        #[cfg(target_os = "linux")]
        notification
            .appname("Antigravity Agent")
            .icon("antigravity-agent")
            .action("default", "default");
        if let Ok(shown) = notification.show() {
            shown.wait_for_action(|action| {
                if action == "default" {
                    window::show(&app);
                }
            });
        }
    });
}
