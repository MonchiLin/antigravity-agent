//! Brings the terminal of a task to the front.

use std::path::Path;
#[cfg(windows)]
use std::time::Duration;

/// Shows the terminal in which this conversation is open, or gives back false when it
/// can't be found. The title is the one the terminal was opened with.
#[cfg(windows)]
pub fn show(title: &str, data: &Path, id: &str, _terminal: &str) -> bool {
    let title = title.to_owned();
    let lock = data.join(format!("presence/{id}.lock"));
    // The interface already uses COM on its own threads, in another way.
    std::thread::spawn(move || find(&title, &lock).unwrap_or(false))
        .join()
        .unwrap_or(false)
}

#[cfg(windows)]
fn find(title: &str, lock: &Path) -> windows::core::Result<bool> {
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
        let look = |fits: &dyn Fn(&str) -> bool| {
            for (window, class, name) in windows_on_screen() {
                if class == "ConsoleWindowClass" && fits(&name) {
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
                    if fits(&tab.CurrentName()?.to_string()) {
                        let choice: IUIAutomationSelectionItemPattern =
                            tab.GetCurrentPattern(UIA_SelectionItemPatternId)?.cast()?;
                        choice.Select()?;
                        return Ok(bring_up(window));
                    }
                }
            }
            windows::core::Result::Ok(false)
        };
        // agy, a command or the user can have changed the title, and two tasks of a project
        // have the same one.
        if let Some(mark) = holders(lock).into_iter().find_map(Mark::new) {
            for _ in 0..10 {
                if look(&|name| name.ends_with(&mark.text))? {
                    return Ok(true);
                }
                std::thread::sleep(Duration::from_millis(30));
            }
            // The user gave the tab a name of its own. Its window is as close as it gets.
            return Ok(windows_on_screen()
                .into_iter()
                .find(|(window, ..)| window.0 as isize == mark.window)
                .is_some_and(|(window, ..)| bring_up(window)));
        }
        look(&|name| name == title)
    }
}

/// The first argument of the helper that marks a title.
#[cfg(windows)]
const MARK: &str = "--mark-title";

/// A terminal whose title has some invisible characters at its end, until this is dropped.
#[cfg(windows)]
struct Mark {
    helper: std::process::Child,
    text: String,
    /// The window it is in.
    window: isize,
}

#[cfg(windows)]
impl Mark {
    /// Marks the console a program runs in, if it has one.
    fn new(pid: u32) -> Option<Self> {
        use std::io::BufRead;
        use std::os::windows::process::CommandExt;
        use std::process::{Command, Stdio};

        let number = uuid::Uuid::new_v4().as_u128();
        let text: String = (0..32)
            .map(|bit| ['\u{200B}', '\u{200C}'][(number >> bit & 1) as usize])
            .collect();
        let mut helper = Command::new(std::env::current_exe().ok()?)
            .args([MARK, &pid.to_string(), &text])
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .creation_flags(0x0000_0008) // DETACHED_PROCESS
            .spawn()
            .ok()?;
        let mut line = String::new();
        let answer = std::io::BufReader::new(helper.stdout.take()?).read_line(&mut line);
        let window = answer.ok().and_then(|_| line.trim().parse().ok());
        let Some(window) = window else {
            let _ = helper.wait();
            return None;
        };
        Some(Self {
            helper,
            text,
            window,
        })
    }
}

#[cfg(windows)]
impl Drop for Mark {
    fn drop(&mut self) {
        // The end of its input is the sign to put the title back.
        drop(self.helper.stdin.take());
        let _ = self.helper.wait();
    }
}

/// Does the work of the helper if the program was started for that. A program can only be
/// in one console, and whoever is in it also gets what the user presses there, so this
/// can't be done by the app itself.
#[cfg(windows)]
pub fn mark_title(args: &[String]) -> bool {
    use std::io::{Read, Write};
    use windows_sys::Win32::System::Console::{
        AttachConsole, FreeConsole, GetConsoleTitleW, GetConsoleWindow, SetConsoleCtrlHandler,
        SetConsoleTitleW,
    };
    use windows_sys::Win32::UI::WindowsAndMessaging::{GetAncestor, GA_ROOTOWNER};

    let [_, flag, pid, mark] = args else {
        return false;
    };
    if flag != MARK {
        return false;
    }
    let mark: Vec<u16> = mark.encode_utf16().collect();
    let read = || {
        let mut text = [0u16; 4096];
        // SAFETY: the length is that of the buffer.
        let length = unsafe { GetConsoleTitleW(text.as_mut_ptr(), 4096) } as usize;
        text[..length.min(text.len())].to_vec()
    };
    let write = |title: &[u16], end: &[u16]| {
        let title: Vec<u16> = title.iter().chain(end).copied().chain([0]).collect();
        // SAFETY: the text ends with a zero.
        unsafe { SetConsoleTitleW(title.as_ptr()) };
    };
    // SAFETY: these only change which console this program is in.
    let window = unsafe {
        FreeConsole();
        if AttachConsole(pid.parse().unwrap_or(0)) == 0 {
            return true;
        }
        SetConsoleCtrlHandler(None, 1);
        GetAncestor(GetConsoleWindow(), GA_ROOTOWNER)
    };
    let wait = std::thread::spawn(|| std::io::stdin().read_to_end(&mut Vec::new()));
    let mut told = false;
    while !wait.is_finished() {
        // Again and again, because agy can change the title at any time.
        let title = read();
        if !title.ends_with(&mark) {
            write(&title, &mark);
        }
        if !told {
            told = true;
            let mut out = std::io::stdout();
            let _ = writeln!(out, "{}", window as isize).and_then(|()| out.flush());
        }
        std::thread::sleep(Duration::from_millis(15));
    }
    if let Some(title) = read().strip_suffix(&*mark) {
        write(title, &[]);
    }
    true
}

/// The other programs that have a file open, as Windows tells it to installers.
#[cfg(windows)]
fn holders(file: &Path) -> Vec<u32> {
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::System::RestartManager::{
        RmEndSession, RmGetList, RmRegisterResources, RmStartSession, CCH_RM_SESSION_KEY,
        RM_PROCESS_INFO,
    };
    const ROOM: u32 = 8;
    let path: Vec<u16> = file.as_os_str().encode_wide().chain([0]).collect();
    let paths = [path.as_ptr()];
    let mut key = [0u16; CCH_RM_SESSION_KEY as usize + 1];
    let mut list = [RM_PROCESS_INFO::default(); ROOM as usize];
    let (mut session, mut needed, mut reasons, mut count) = (0, 0, 0, ROOM);
    // SAFETY: everything handed over outlives the calls, and `count` is the room in `list`.
    let found = unsafe {
        if RmStartSession(&raw mut session, 0, key.as_mut_ptr()) != 0 {
            return Vec::new();
        }
        let found = RmRegisterResources(
            session,
            1,
            paths.as_ptr(),
            0,
            std::ptr::null(),
            0,
            std::ptr::null(),
        ) == 0
            && RmGetList(
                session,
                &raw mut needed,
                &raw mut count,
                list.as_mut_ptr(),
                &raw mut reasons,
            ) == 0;
        RmEndSession(session);
        found
    };
    list.iter()
        .take(if found { count as usize } else { 0 })
        .map(|info| info.Process.dwProcessId)
        // This app looks at the file now and then.
        .filter(|pid| *pid != std::process::id())
        .collect()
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
