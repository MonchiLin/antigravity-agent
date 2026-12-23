//! Puts a shortcut for one account on the desktop. It starts this program, which
//! then opens the account's app with all the usual checks.

#[cfg(unix)]
use std::fs;
use std::io;
use std::path::{Path, PathBuf};

use tauri::{AppHandle, Manager};

use crate::store::core;
use crate::window;
use antigravity_agent_core::model::{Problem, Result};
use antigravity_agent_core::{accounts, desktop, switch};

/// Followed by the account's ID.
const OPEN: &str = "--open-account=";
/// Followed by the project's ID. Used by the command line.
pub const PROJECT: &str = "--open-project=";
/// Followed by an account's ID, together with the folder that should use it.
pub const USE: &str = "--use-account=";
pub const FOLDER: &str = "--folder=";

pub fn create(app: &AppHandle, id: &str) -> Result<()> {
    let account = accounts::find(core(app), id)?;
    let desktop = app
        .path()
        .desktop_dir()
        .map_err(|e| Problem::with("shortcut_failed", e))?;
    let name: String = format!("Antigravity - {}", account.name)
        .chars()
        // Not allowed in file names on some system.
        .map(|c| {
            if c.is_control() || "<>:\"/\\|?*".contains(c) {
                '_'
            } else {
                c
            }
        })
        .collect();
    let program = program().map_err(|e| Problem::with("shortcut_failed", e))?;
    write(
        app,
        &desktop,
        name.trim_end_matches(['.', ' ']),
        &program,
        &format!("{OPEN}{id}"),
    )
    .map_err(|e| Problem::with("shortcut_failed", e))
}

/// Does what the arguments ask for. Tells whether there was something.
pub fn follow(app: &AppHandle, args: &[String]) -> bool {
    let after = |start: &str| args.iter().find_map(|arg| arg.strip_prefix(start));
    if let (Some(account), Some(folder)) = (after(USE), after(FOLDER)) {
        let (app, account, folder) = (app.clone(), account.to_owned(), folder.to_owned());
        tauri::async_runtime::spawn(async move {
            if let Err(problem) = crate::use_account(&app, folder, account).await {
                window::explain(&app, problem);
            }
        });
        return true;
    }
    if let Some(id) = args.iter().find_map(|arg| arg.strip_prefix(PROJECT)) {
        let (app, id) = (app.clone(), id.to_owned());
        tauri::async_runtime::spawn(async move {
            if let Err(problem) = switch::open_project(core(&app), &id).await {
                window::explain(&app, problem);
            }
        });
        return true;
    }
    let Some(id) = args.iter().find_map(|arg| arg.strip_prefix(OPEN)) else {
        return false;
    };
    let (app, id) = (app.clone(), id.to_owned());
    std::thread::spawn(move || {
        if let Err(problem) = desktop::open(core(&app), &id) {
            window::explain(&app, problem);
        }
    });
    true
}

fn program() -> io::Result<PathBuf> {
    // An AppImage runs from a folder that is gone afterwards.
    if let Some(image) = std::env::var_os("APPIMAGE") {
        return Ok(image.into());
    }
    std::env::current_exe()
}

#[cfg(windows)]
fn write(
    _app: &AppHandle,
    desktop: &Path,
    name: &str,
    program: &Path,
    arg: &str,
) -> io::Result<()> {
    use windows::core::{Interface, HSTRING};
    use windows::Win32::System::Com::{
        CoCreateInstance, CoInitializeEx, CoUninitialize, IPersistFile, CLSCTX_INPROC_SERVER,
        COINIT_APARTMENTTHREADED,
    };
    use windows::Win32::UI::Shell::{IShellLinkW, ShellLink};

    let file = desktop.join(format!("{name}.lnk"));
    let (file, program, arg) = (
        HSTRING::from(file.as_path()),
        HSTRING::from(program),
        HSTRING::from(arg),
    );
    // On a thread of its own, whose COM setup nothing else depends on.
    let made = std::thread::spawn(move || -> windows::core::Result<()> {
        // SAFETY: COM is set up on this thread before it is used, everything it
        // hands out is gone before it is closed, and the texts outlive the calls.
        unsafe {
            CoInitializeEx(None, COINIT_APARTMENTTHREADED).ok()?;
            let result = (|| {
                let link: IShellLinkW = CoCreateInstance(&ShellLink, None, CLSCTX_INPROC_SERVER)?;
                link.SetPath(&program)?;
                link.SetArguments(&arg)?;
                link.SetIconLocation(&program, 0)?;
                link.cast::<IPersistFile>()?.Save(&file, true)
            })();
            CoUninitialize();
            result
        }
    });
    made.join()
        .map_err(|_| io::Error::other("the shortcut couldn't be made"))?
        .map_err(io::Error::other)
}

/// A small app, because a Finder alias can't carry the account.
#[cfg(target_os = "macos")]
fn write(app: &AppHandle, desktop: &Path, name: &str, program: &Path, arg: &str) -> io::Result<()> {
    use std::os::unix::fs::PermissionsExt;

    let bundle = desktop.join(format!("{name}.app"));
    let inside = bundle.join("Contents");
    fs::create_dir_all(inside.join("MacOS"))?;
    fs::create_dir_all(inside.join("Resources"))?;
    let xml = |text: &str| {
        text.replace('&', "&amp;")
            .replace('<', "&lt;")
            .replace('>', "&gt;")
    };
    let id = arg.trim_start_matches(OPEN);
    fs::write(
        inside.join("Info.plist"),
        format!(
            r#"<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleExecutable</key><string>open</string>
<key>CFBundleIconFile</key><string>icon</string>
<key>CFBundleIdentifier</key><string>{}.open.{}</string>
<key>CFBundleName</key><string>{}</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>LSUIElement</key><true/>
</dict></plist>
"#,
            xml(&app.config().identifier),
            xml(id),
            xml(name)
        ),
    )?;
    let icon = program
        .parent()
        .unwrap_or(program)
        .join("../Resources/icon.icns");
    if icon.is_file() {
        fs::copy(icon, inside.join("Resources/icon.icns"))?;
    }
    let script = inside.join("MacOS/open");
    let quote = |text: &str| format!("'{}'", text.replace('\'', r"'\''"));
    fs::write(
        &script,
        format!(
            "#!/bin/sh\nexec {} {}\n",
            quote(&program.to_string_lossy()),
            quote(arg)
        ),
    )?;
    fs::set_permissions(script, fs::Permissions::from_mode(0o755))
}

#[cfg(target_os = "linux")]
fn write(
    _app: &AppHandle,
    desktop: &Path,
    name: &str,
    program: &Path,
    arg: &str,
) -> io::Result<()> {
    use std::os::unix::fs::PermissionsExt;

    // The format's own rules for quoting.
    let program = program.to_string_lossy();
    let mut quoted = String::new();
    for c in program.chars() {
        match c {
            '"' | '`' | '$' | '\\' => quoted.extend(['\\', '\\', c]),
            '%' => quoted.push_str("%%"),
            _ => quoted.push(c),
        }
    }
    let file = desktop.join(format!("{name}.desktop"));
    fs::write(
        &file,
        format!(
            "[Desktop Entry]\nType=Application\nName={name}\nExec=\"{quoted}\" {arg}\nIcon=antigravity-agent\nTerminal=false\n"
        ),
    )?;
    fs::set_permissions(file, fs::Permissions::from_mode(0o755))
}
