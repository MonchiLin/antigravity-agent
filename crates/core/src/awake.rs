//! Keeps the computer from falling asleep by itself while agy works.
//!
//! Only that: the screen still turns off and locks, and choosing sleep or closing the lid
//! still works. The system ends the request itself when this app is gone, however it ended.

use std::collections::HashMap;
use std::path::Path;
use std::time::{Duration, Instant};

use crate::core::Core;
use crate::lang::pick;
use crate::model::Problem;
use crate::talks::{self, State};
use crate::tasks::{self, Key, Stamp, Task};

/// A task in which nothing happens for this long may never go on. Longer than a build or a
/// test normally says nothing.
const QUIET: Duration = Duration::from_secs(60 * 60);

/// Follows the tasks, and asks the system for as long as one of them is at work.
#[derive(Default)]
pub struct Awake {
    request: Option<system::Request>,
    /// What was last saved about each task, and since when it is the same.
    seen: HashMap<Key, (Vec<[Stamp; 2]>, Instant)>,
    /// The system said no. It isn't asked again until the setting or the tasks change.
    refused: bool,
}

impl Awake {
    /// Looks at the tasks as they are now. Tells whether what the window shows has changed.
    pub fn follow(&mut self, app: &Core, tasks: &[Task]) -> bool {
        let wanted = app.store().data().settings.stay_awake;
        let busy = wanted && self.is_busy(app, tasks);
        let before = app.store().awake.lock().unwrap().clone();
        if !busy {
            self.request = None;
            self.refused = false;
        } else if self.request.is_none() && !self.refused {
            let why = pick(
                app,
                [
                    "agy is working on a task",
                    "agy 正在执行任务",
                    "agy 正在執行任務",
                ],
            );
            match system::Request::new(why) {
                Ok(request) => self.request = Some(request),
                Err(e) => {
                    self.refused = true;
                    *app.store().awake.lock().unwrap() = Some(Problem::with("awake_refused", e));
                }
            }
        }
        if self.request.is_some() || !wanted {
            *app.store().awake.lock().unwrap() = None;
        }
        let now = app.store().awake.lock().unwrap().clone();
        now != before
    }

    fn is_busy(&mut self, app: &Core, tasks: &[Task]) -> bool {
        // One that waits for the user can do so all night.
        let working: Vec<&Task> = tasks.iter().filter(|t| t.state == State::Working).collect();
        let key = |task: &Task| (task.account_id.clone(), task.place, task.id.clone());
        self.seen
            .retain(|known, _| working.iter().any(|task| key(task) == *known));
        let mut busy = false;
        for task in working {
            let home = app.store().account_home(&task.account_id);
            let now = changes(&home.join(task.place.data()), &task.id);
            let since = match self.seen.get(&key(task)) {
                Some((before, since)) if *before == now => *since,
                _ => Instant::now(),
            };
            self.seen.insert(key(task), (now, since));
            busy |= since.elapsed() < QUIET;
        }
        busy
    }
}

/// Every answer, and every line of a command, changes one of these files. Subagents have
/// their own.
fn changes(data: &Path, id: &str) -> Vec<[Stamp; 2]> {
    let helpers = talks::at_work(data, id).unwrap_or_default();
    [id.to_owned()]
        .iter()
        .chain(&helpers)
        .map(|id| tasks::stamps(&data.join(format!("conversations/{id}.db"))))
        .collect()
}

#[cfg(windows)]
mod system {
    use std::io;
    use std::os::windows::io::{AsRawHandle, FromRawHandle, OwnedHandle};

    use windows_sys::Win32::System::Power::{
        PowerCreateRequest, PowerRequestSystemRequired, PowerSetRequest,
    };
    use windows_sys::Win32::System::SystemServices::POWER_REQUEST_CONTEXT_VERSION;
    use windows_sys::Win32::System::Threading::{
        POWER_REQUEST_CONTEXT_SIMPLE_STRING, REASON_CONTEXT, REASON_CONTEXT_0,
    };

    /// Lasts until it is dropped. `powercfg /requests` lists it with the reason.
    pub struct Request {
        _handle: OwnedHandle,
    }

    impl Request {
        pub fn new(why: &str) -> io::Result<Self> {
            let mut text: Vec<u16> = why.encode_utf16().chain([0]).collect();
            let context = REASON_CONTEXT {
                Version: POWER_REQUEST_CONTEXT_VERSION,
                Flags: POWER_REQUEST_CONTEXT_SIMPLE_STRING,
                Reason: REASON_CONTEXT_0 {
                    SimpleReasonString: text.as_mut_ptr(),
                },
            };
            // SAFETY: Windows copies the text, which outlives the call, and the new handle
            // is owned from here on.
            unsafe {
                let handle = PowerCreateRequest(&raw const context);
                // This one fails with an invalid handle, not with none.
                if handle.is_null() || handle as isize == -1 {
                    return Err(io::Error::last_os_error());
                }
                let handle = OwnedHandle::from_raw_handle(handle);
                if PowerSetRequest(handle.as_raw_handle(), PowerRequestSystemRequired) == 0 {
                    return Err(io::Error::last_os_error());
                }
                Ok(Self { _handle: handle })
            }
        }
    }
}

#[cfg(target_os = "macos")]
mod system {
    use std::io;
    use std::process::{Child, Command, Stdio};

    /// Runs until it is dropped, or until this app is gone.
    pub struct Request {
        caffeinate: Child,
    }

    impl Request {
        /// macOS shows "caffeinate" as the reason, so the given one isn't used.
        pub fn new(_why: &str) -> io::Result<Self> {
            // -i is only about falling asleep by itself, and -w ends it together with this
            // app, also after a crash.
            let caffeinate = Command::new("/usr/bin/caffeinate")
                .args(["-i", "-w", &std::process::id().to_string()])
                .stdin(Stdio::null())
                .stdout(Stdio::null())
                .stderr(Stdio::null())
                .spawn()?;
            Ok(Self { caffeinate })
        }
    }

    impl Drop for Request {
        fn drop(&mut self) {
            let _ = self.caffeinate.kill();
            let _ = self.caffeinate.wait();
        }
    }
}

/// Asks the desktop, which decides about sleep on Linux. The system below it is never asked:
/// it could want a password, and it would hold off the lid as well.
#[cfg(target_os = "linux")]
mod system {
    use zbus::blocking::Connection;

    /// GNOME's word for "don't suspend". The screen still turns off.
    const SUSPEND: u32 = 4;
    const NAME: &str = "Antigravity Agent";

    /// The desktop forgets the request when the connection is gone.
    pub struct Request {
        _connection: Connection,
    }

    impl Request {
        pub fn new(why: &str) -> zbus::Result<Self> {
            let connection = Connection::session()?;
            // GNOME, Cinnamon and MATE know the first one. KDE, XFCE and others the second.
            let first = connection.call_method(
                Some("org.gnome.SessionManager"),
                "/org/gnome/SessionManager",
                Some("org.gnome.SessionManager"),
                "Inhibit",
                &(NAME, 0u32, why, SUSPEND),
            );
            if first.is_err() {
                connection.call_method(
                    Some("org.freedesktop.PowerManagement"),
                    "/org/freedesktop/PowerManagement/Inhibit",
                    Some("org.freedesktop.PowerManagement.Inhibit"),
                    "Inhibit",
                    &(NAME, why),
                )?;
            }
            Ok(Self {
                _connection: connection,
            })
        }
    }
}
