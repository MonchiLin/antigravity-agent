//! Lets a program run without starting others.
//!
//! agy starts all MCP servers of the account each time it runs, also when it only looks up
//! the quota, and has no option to leave them out. It answers the same without them.
//!
//! Where a system doesn't offer this, the program runs as usual.

use std::path::Path;

use tokio::process::{Child, Command};

/// A command for the program. Once it runs, `started` has to be told.
#[cfg(not(target_os = "macos"))]
pub fn command(program: &Path) -> Command {
    #[allow(unused_mut)]
    let mut command = Command::new(program);
    #[cfg(target_os = "linux")]
    linux::limit(&mut command, program);
    command
}

/// A command for the program. Once it runs, `started` has to be told.
#[cfg(target_os = "macos")]
pub fn command(program: &Path) -> Command {
    const SANDBOX: &str = "/usr/bin/sandbox-exec";
    // Both belong to macOS, and agy itself uses them: scutil tells it the system's proxy.
    const RULES: &str = "(version 1)(allow default)(deny process-exec)\
        (allow process-exec (literal (param \"PROGRAM\"))\
        (literal \"/usr/sbin/scutil\") (literal \"/usr/bin/security\"))";
    // The rules are about the file itself, not about a link to it.
    let (Ok(real), true) = (program.canonicalize(), Path::new(SANDBOX).is_file()) else {
        return Command::new(program);
    };
    let mut place = std::ffi::OsString::from("PROGRAM=");
    place.push(&real);
    let mut command = Command::new(SANDBOX);
    command.arg("-D").arg(place).args(["-p", RULES]).arg(real);
    command
}

/// Windows can only limit a program that already runs. agy takes much longer than this to
/// get to its servers.
pub fn started(child: &Child) {
    #[cfg(windows)]
    let _ = windows::limit(child);
    #[cfg(not(windows))]
    let _ = child;
}

#[cfg(windows)]
mod windows {
    use std::io;
    use std::os::windows::io::{AsRawHandle, FromRawHandle, OwnedHandle};
    use std::ptr;

    use tokio::process::Child;
    use windows_sys::Win32::System::JobObjects::{
        AssignProcessToJobObject, CreateJobObjectW, JobObjectBasicLimitInformation,
        SetInformationJobObject, JOBOBJECT_BASIC_LIMIT_INFORMATION,
        JOB_OBJECT_LIMIT_ACTIVE_PROCESS,
    };

    /// Puts the program into a group that has room for one. Windows keeps the group for as
    /// long as the program runs.
    pub fn limit(child: &Child) -> io::Result<()> {
        let program = child.raw_handle().ok_or(io::ErrorKind::NotFound)?;
        let rules = JOBOBJECT_BASIC_LIMIT_INFORMATION {
            LimitFlags: JOB_OBJECT_LIMIT_ACTIVE_PROCESS,
            ActiveProcessLimit: 1,
            ..Default::default()
        };
        // SAFETY: the new handle is owned from here on, `rules` has the type and the size
        // that belong to its kind, and `child` keeps its handle open meanwhile.
        unsafe {
            let group = CreateJobObjectW(ptr::null(), ptr::null());
            if group.is_null() {
                return Err(io::Error::last_os_error());
            }
            let group = OwnedHandle::from_raw_handle(group);
            let set = SetInformationJobObject(
                group.as_raw_handle(),
                JobObjectBasicLimitInformation,
                (&raw const rules).cast(),
                size_of_val(&rules) as u32,
            );
            if set == 0 || AssignProcessToJobObject(group.as_raw_handle(), program) == 0 {
                return Err(io::Error::last_os_error());
            }
        }
        Ok(())
    }
}

/// Landlock, which is part of Linux since 5.13 and needs no special rights.
#[cfg(target_os = "linux")]
mod linux {
    use std::fs::File;
    use std::io;
    use std::os::fd::{AsRawFd, FromRawFd, OwnedFd};
    use std::path::Path;

    use tokio::process::Command;

    /// Linux starts a program through one of these, unless it needs no libraries.
    const LOADERS: [&str; 4] = [
        "/lib64/ld-linux-x86-64.so.2",
        "/lib/ld-linux-aarch64.so.1",
        "/lib/ld-musl-x86_64.so.1",
        "/lib/ld-musl-aarch64.so.1",
    ];
    // From linux/landlock.h.
    const EXECUTE: u64 = 1;
    const RULE_PATH: libc::c_int = 1;

    #[repr(C)]
    struct Ruleset {
        handled: u64,
    }

    #[repr(C, packed)]
    struct PathRule {
        allowed: u64,
        file: i32,
    }

    pub fn limit(command: &mut Command, program: &Path) {
        let Ok(rules) = rules(program) else {
            return;
        };
        // SAFETY: only makes system calls, which is allowed between fork and exec.
        unsafe {
            command.pre_exec(move || {
                // Without the limit the program runs all the same.
                if libc::prctl(libc::PR_SET_NO_NEW_PRIVS, 1, 0, 0, 0) == 0 {
                    libc::syscall(libc::SYS_landlock_restrict_self, rules.as_raw_fd(), 0);
                }
                Ok(())
            });
        }
    }

    /// Nothing may be started but the program itself.
    fn rules(program: &Path) -> io::Result<OwnedFd> {
        let ruleset = Ruleset { handled: EXECUTE };
        // SAFETY: the size is that of `ruleset`, and the new descriptor is owned here.
        let rules = unsafe {
            let rules = libc::syscall(
                libc::SYS_landlock_create_ruleset,
                &raw const ruleset,
                size_of_val(&ruleset),
                0,
            );
            if rules < 0 {
                return Err(io::Error::last_os_error());
            }
            OwnedFd::from_raw_fd(rules as i32)
        };
        allow(&rules, program)?;
        for loader in LOADERS.map(Path::new) {
            if loader.exists() {
                allow(&rules, loader)?;
            }
        }
        Ok(rules)
    }

    fn allow(rules: &OwnedFd, path: &Path) -> io::Result<()> {
        let file = File::open(path)?;
        let rule = PathRule {
            allowed: EXECUTE,
            file: file.as_raw_fd(),
        };
        // SAFETY: `rule` is of the kind that is named, and `file` stays open meanwhile.
        let added = unsafe {
            libc::syscall(
                libc::SYS_landlock_add_rule,
                rules.as_raw_fd(),
                RULE_PATH,
                &raw const rule,
                0,
            )
        };
        if added < 0 {
            return Err(io::Error::last_os_error());
        }
        Ok(())
    }
}
