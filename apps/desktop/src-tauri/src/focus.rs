//! Brings the terminal of a task to the front.

use std::path::Path;

/// Shows the terminal in which this conversation is open, or gives back false when it
/// can't be found. The title is the one the terminal was opened with.
#[cfg(windows)]
pub fn show(title: &str, _data: &Path, _id: &str, _terminal: &str) -> bool {
    let title = title.to_owned();
    // The interface already uses COM on its own threads, in another way.
    std::thread::spawn(move || find(&title).unwrap_or(false))
        .join()
        .unwrap_or(false)
}

#[cfg(windows)]
fn find(title: &str) -> windows::core::Result<bool> {
    use windows::core::Interface;
    use windows::Win32::System::Com::{
        CoCreateInstance, CoInitializeEx, CLSCTX_INPROC_SERVER, COINIT_MULTITHREADED,
    };
    use windows::Win32::UI::Accessibility::{
        CUIAutomation, IUIAutomation, IUIAutomationSelectionItemPattern, TreeScope_Descendants,
        UIA_ControlTypePropertyId, UIA_SelectionItemPatternId, UIA_TabItemControlTypeId,
    };

    // SAFETY: the calls only get values that live until they return.
    unsafe {
        CoInitializeEx(None, COINIT_MULTITHREADED).ok()?;
        let automation: IUIAutomation =
            CoCreateInstance(&CUIAutomation, None, CLSCTX_INPROC_SERVER)?;
        let tab = automation.CreatePropertyCondition(
            UIA_ControlTypePropertyId,
            &UIA_TabItemControlTypeId.0.into(),
        )?;
        for (window, class, name) in windows_on_screen() {
            if class == "ConsoleWindowClass" && name == title {
                return Ok(bring_up(window));
            }
            if class != "CASCADIA_HOSTING_WINDOW_CLASS" {
                continue;
            }
            // A window that is just closing isn't worth giving up for.
            let Ok(tabs) = automation
                .ElementFromHandle(window)
                .and_then(|w| w.FindAll(TreeScope_Descendants, &tab))
            else {
                continue;
            };
            for i in 0..tabs.Length()? {
                let tab = tabs.GetElement(i)?;
                if tab.CurrentName()? == *title {
                    let choice: IUIAutomationSelectionItemPattern =
                        tab.GetCurrentPattern(UIA_SelectionItemPatternId)?.cast()?;
                    choice.Select()?;
                    return Ok(bring_up(window));
                }
            }
        }
    }
    Ok(false)
}

#[cfg(windows)]
fn windows_on_screen() -> Vec<(windows::Win32::Foundation::HWND, String, String)> {
    use windows::core::BOOL;
    use windows::Win32::Foundation::{HWND, LPARAM};
    use windows::Win32::UI::WindowsAndMessaging::{
        EnumWindows, GetClassNameW, GetWindowTextW, IsWindowVisible,
    };

    unsafe extern "system" fn each(window: HWND, list: LPARAM) -> BOOL {
        let mut text = [0; 512];
        // SAFETY: the list outlives the call below, which is the only one.
        unsafe {
            if IsWindowVisible(window).as_bool() {
                let length = GetClassNameW(window, &mut text);
                let class =
                    String::from_utf16_lossy(&text[..length.max(0).cast_unsigned() as usize]);
                let length = GetWindowTextW(window, &mut text);
                let name =
                    String::from_utf16_lossy(&text[..length.max(0).cast_unsigned() as usize]);
                (*(list.0 as *mut Vec<(HWND, String, String)>)).push((window, class, name));
            }
        }
        true.into()
    }
    let mut list = Vec::new();
    // SAFETY: `each` only runs during this call.
    let _ = unsafe { EnumWindows(Some(each), LPARAM(&raw mut list as isize)) };
    list
}

#[cfg(windows)]
fn bring_up(window: windows::Win32::Foundation::HWND) -> bool {
    use windows::Win32::UI::WindowsAndMessaging::{
        GetForegroundWindow, IsIconic, SetForegroundWindow, ShowWindow, SW_RESTORE,
    };
    // SAFETY: a window that is gone only makes these calls fail.
    unsafe {
        if IsIconic(window).as_bool() {
            let _ = ShowWindow(window, SW_RESTORE);
        }
        SetForegroundWindow(window).as_bool() || GetForegroundWindow() == window
    }
}

#[cfg(target_os = "macos")]
pub fn show(_title: &str, data: &Path, id: &str, terminal: &str) -> bool {
    use std::process::Command;
    let ask = |program: &str, args: &[&str]| {
        let output = Command::new(program).args(args).output().ok()?;
        let text = String::from_utf8_lossy(&output.stdout).trim().to_owned();
        (!text.is_empty()).then_some(text)
    };
    // agy keeps this file open, and the terminal is where it runs.
    let lock = data.join(format!("presence/{id}.lock"));
    let tty = ask("/usr/sbin/lsof", &["-t", &lock.to_string_lossy()])
        .and_then(|pids| ask("/bin/ps", &["-o", "tty=", "-p", pids.lines().next()?]))
        .filter(|tty| tty.starts_with("tty") && tty.chars().all(|c| c.is_ascii_alphanumeric()));
    let Some(tty) = tty else {
        return false;
    };
    let script = if terminal == "iTerm" {
        format!(
            r#"tell application "iTerm"
                repeat with w in windows
                    repeat with t in tabs of w
                        repeat with s in sessions of t
                            if tty of s is "/dev/{tty}" then
                                select w
                                select t
                                select s
                                activate
                                return "found"
                            end if
                        end repeat
                    end repeat
                end repeat
            end tell"#
        )
    } else {
        format!(
            r#"tell application "Terminal"
                repeat with w in windows
                    repeat with t in tabs of w
                        if tty of t is "/dev/{tty}" then
                            set selected of t to true
                            set index of w to 1
                            activate
                            return "found"
                        end if
                    end repeat
                end repeat
            end tell"#
        )
    };
    // macOS asks once whether this app may control the terminal. If the user says no,
    // the terminal still comes to the front, with the window that was used last.
    ask("/usr/bin/osascript", &["-e", &script]).is_some_and(|text| text == "found")
        || Command::new("/usr/bin/open")
            .args(["-a", terminal])
            .status()
            .is_ok_and(|status| status.success())
}

/// There is no way that works with every desktop.
#[cfg(target_os = "linux")]
pub fn show(_title: &str, _data: &Path, _id: &str, _terminal: &str) -> bool {
    false
}
