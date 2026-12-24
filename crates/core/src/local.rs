//! Copies the sign-in agy already uses on this computer into a new account.
//!
//! This is the only place that reads a credential. It runs when the user asks
//! for it, and the content goes straight into the account's home unchanged.

use std::fs;
use std::io::Write;
use std::path::Path;

use serde_json::Value;
use uuid::Uuid;

use crate::core::Core;
use crate::model::{Problem, Result};
use crate::{accounts, agy, proxy};

const TOKEN: &str = "antigravity-oauth-token";
const UNIFIED_TOKEN: &str = "antigravity-oauth-token-unified";
/// An empty file that tells agy to use the unified token.
const UNIFIED_SESSION: &str = "antigravity-oauth-token-unified-session";

struct SignIn {
    secret: String,
    unified: bool,
}

pub async fn import(app: &Core, name: &str, proxy: &str) -> Result<String> {
    let name = accounts::valid_name(name)?;
    let proxy = proxy::valid(proxy)?;
    agy::ready(app).await?;
    let real_home = app.store().real_home.clone();
    // The system may ask the user for permission, so don't block other work.
    let sign_in = tokio::task::spawn_blocking({
        let real_home = real_home.clone();
        move || find(&real_home)
    })
    .await
    .map_err(|e| Problem::with("local_unreadable", e))??;

    let id = Uuid::new_v4().to_string();
    let home = app.store().create_pending_home(&id, &proxy)?;
    let result = async {
        write(&sign_in, &real_home, &home).map_err(|e| Problem::with("storage", e))?;
        let email = agy::email(app, &home).await.map_err(|mut problem| {
            if problem.code == "signed_out" {
                problem.code = "no_local_sign_in".into();
            }
            problem
        })?;
        accounts::add(app, &id, &name, &email)
    }
    .await;
    match result {
        Ok(()) => {
            app.store().confirm_home(&id);
            accounts::refresh_in_background(app, id.clone());
            Ok(id)
        }
        Err(problem) => {
            app.store().discard_pending_home(&id);
            Err(problem)
        }
    }
}

/// Looks where agy itself would look, in the same order.
fn find(real_home: &Path) -> Result<SignIn> {
    let gemini = real_home.join(".gemini");
    let cli = gemini.join("antigravity-cli");
    let shared_session = gemini.join("antigravity-unified-session").is_file();
    let unified = shared_session || cli.join(UNIFIED_SESSION).is_file();
    let user = if unified {
        "antigravity-unified"
    } else {
        "antigravity"
    };
    let files = if unified {
        vec![cli.join(UNIFIED_TOKEN)]
    } else {
        vec![
            cli.join(TOKEN),
            gemini.join("jetski-standalone-oauth-token"),
        ]
    };

    // With only the file marker, agy isn't using the system's store.
    let stored = if unified && !shared_session {
        Ok(None)
    } else {
        system_secret(user)
    };
    let secret = match stored {
        Ok(Some(secret)) => secret,
        other => match files.iter().find_map(|file| fs::read_to_string(file).ok()) {
            Some(secret) => secret,
            None => {
                other.map_err(|e| Problem::with("local_unreadable", e))?;
                return Err(Problem::new("no_local_sign_in"));
            }
        },
    };
    check(&secret)?;
    Ok(SignIn { secret, unified })
}

fn check(secret: &str) -> Result<()> {
    // Never include the parser's message: it could quote part of the secret.
    let value: Value =
        serde_json::from_str(secret).map_err(|_| Problem::new("local_unreadable"))?;
    if value["token"]["refresh_token"]
        .as_str()
        .unwrap_or_default()
        .is_empty()
    {
        return Err(Problem::new("no_local_sign_in"));
    }
    // Business sign-ins also depend on a Cloud project in agy's settings.
    match value["auth_method"].as_str() {
        None | Some("" | "consumer") => Ok(()),
        Some(_) => Err(Problem::new("local_unsupported")),
    }
}

fn write(sign_in: &SignIn, real_home: &Path, home: &Path) -> std::io::Result<()> {
    let target = home.join(".gemini/antigravity-cli");
    fs::create_dir_all(&target)?;
    // Google may ask to verify an account that shows up from a new
    // installation, so the copy keeps the one it already knows.
    for app in ["antigravity-cli", "antigravity"] {
        let installation = real_home.join(".gemini").join(app).join("installation_id");
        if installation.is_file() {
            let dir = home.join(".gemini").join(app);
            fs::create_dir_all(&dir)?;
            fs::copy(installation, dir.join("installation_id"))?;
        }
    }
    if sign_in.unified {
        write_private(&target.join(UNIFIED_TOKEN), &sign_in.secret)?;
        write_private(&target.join(UNIFIED_SESSION), "")
    } else {
        write_private(&target.join(TOKEN), &sign_in.secret)
    }
}

fn write_private(path: &Path, text: &str) -> std::io::Result<()> {
    let mut options = fs::OpenOptions::new();
    options.write(true).create_new(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    options.open(path)?.write_all(text.as_bytes())
}

/// agy saves its sign-in under the service "gemini".
#[cfg(windows)]
fn system_secret(user: &str) -> std::result::Result<Option<String>, String> {
    use windows_sys::Win32::Foundation::ERROR_NOT_FOUND;
    use windows_sys::Win32::Security::Credentials::{
        CredFree, CredReadW, CREDENTIALW, CRED_TYPE_GENERIC,
    };

    let target: Vec<u16> = format!("gemini:{user}\0").encode_utf16().collect();
    let mut found: *mut CREDENTIALW = std::ptr::null_mut();
    // SAFETY: `target` ends with a null, and `found` is only read after
    // CredReadW reports success. It is freed once, after the copy.
    let bytes = unsafe {
        if CredReadW(target.as_ptr(), CRED_TYPE_GENERIC, 0, &mut found) == 0 {
            let error = std::io::Error::last_os_error();
            return if error.raw_os_error() == Some(ERROR_NOT_FOUND as i32) {
                Ok(None)
            } else {
                Err(error.to_string())
            };
        }
        let credential = &*found;
        let bytes = if credential.CredentialBlob.is_null() {
            Vec::new()
        } else {
            let size = credential.CredentialBlobSize as usize;
            std::slice::from_raw_parts(credential.CredentialBlob, size).to_vec()
        };
        CredFree(found.cast());
        bytes
    };
    String::from_utf8(bytes)
        .map(|secret| (!secret.is_empty()).then_some(secret))
        .map_err(|_| "unexpected credential format".into())
}

/// Uses the same system tool as agy, so macOS doesn't ask for a password.
#[cfg(target_os = "macos")]
fn system_secret(user: &str) -> std::result::Result<Option<String>, String> {
    use base64::Engine;

    let output = std::process::Command::new("/usr/bin/security")
        .args(["find-generic-password", "-s", "gemini", "-a", user, "-w"])
        .output()
        .map_err(|e| e.to_string())?;
    match output.status.code() {
        Some(0) => {}
        Some(44) => return Ok(None), // not found
        _ => return Err(String::from_utf8_lossy(&output.stderr).trim().to_owned()),
    }
    let invalid = || "unexpected credential format".to_owned();
    let text = String::from_utf8(output.stdout).map_err(|_| invalid())?;
    let text = text.trim();
    let Some(encoded) = text.strip_prefix("go-keyring-base64:") else {
        return Ok(Some(text.to_owned()));
    };
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(encoded)
        .map_err(|_| invalid())?;
    String::from_utf8(bytes).map(Some).map_err(|_| invalid())
}

#[cfg(target_os = "linux")]
fn system_secret(user: &str) -> std::result::Result<Option<String>, String> {
    let output = std::process::Command::new("secret-tool")
        .args(["lookup", "service", "gemini", "username", user])
        .output()
        .map_err(|e| format!("secret-tool: {e}"))?;
    if !output.status.success() {
        let error = String::from_utf8_lossy(&output.stderr).trim().to_owned();
        return if error.is_empty() {
            Ok(None)
        } else {
            Err(error)
        };
    }
    String::from_utf8(output.stdout)
        .map(|secret| (!secret.is_empty()).then_some(secret))
        .map_err(|_| "unexpected credential format".into())
}
