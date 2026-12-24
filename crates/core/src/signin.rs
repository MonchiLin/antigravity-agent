//! Drives `agy login --no-browser`: agy prints a Google link, the user signs in
//! and pastes the code back, and agy stores the result in the account's home.

use std::process::Stdio;
use std::time::Duration;

use serde::Serialize;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::process::{Child, ChildStderr, ChildStdin, ChildStdout};
use uuid::Uuid;

use crate::core::Core;
use crate::model::{Problem, Result};
use crate::{accounts, agy, desktop, history, proxy};

pub struct Session {
    id: String,
    account_id: String,
    /// Set when this sign-in creates an account instead of renewing one.
    new_name: Option<String>,
    url: String,
    child: Child,
    stdin: ChildStdin,
    output: tokio::task::JoinHandle<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Started {
    session_id: String,
    url: String,
}

/// The proxy is for a new account. One that is signed in again has its own already.
pub async fn start(
    app: &Core,
    account_id: Option<String>,
    name: String,
    proxy: &str,
) -> Result<Started> {
    cancel(app).await;
    let binary = agy::ready(app).await?;
    let (account_id, new_name) = match account_id {
        Some(id) => {
            accounts::find(app, &id)?;
            (id, None)
        }
        None => (
            Uuid::new_v4().to_string(),
            Some(accounts::valid_name(&name)?),
        ),
    };
    let home = match new_name {
        Some(_) => {
            let proxy = proxy::valid(proxy)?;
            app.store().create_pending_home(&account_id, &proxy)?
        }
        None => app.store().account_home(&account_id),
    };

    let opened = open_session(app, &binary, &home, account_id.clone(), new_name).await;
    match opened {
        Ok(session) => {
            let started = Started {
                session_id: session.id.clone(),
                url: session.url.clone(),
            };
            *app.store().sign_in.lock().await = Some(session);
            Ok(started)
        }
        Err(problem) => {
            app.store().discard_pending_home(&account_id);
            Err(problem)
        }
    }
}

async fn open_session(
    app: &Core,
    binary: &std::path::Path,
    home: &std::path::Path,
    account_id: String,
    new_name: Option<String>,
) -> Result<Session> {
    let mut child = agy::command(app, binary, home)
        .args(["login", "--no-browser"])
        .stdin(Stdio::piped())
        .spawn()
        .map_err(|e| Problem::with("agy_failed", e))?;
    let (Some(stdin), Some(mut stdout), Some(stderr)) =
        (child.stdin.take(), child.stdout.take(), child.stderr.take())
    else {
        return Err(Problem::new("agy_failed"));
    };

    let mut seen = Vec::new();
    let url = tokio::time::timeout(Duration::from_secs(30), read_url(&mut stdout, &mut seen))
        .await
        .map_err(|_| Problem::new("timeout"))?;
    // Keep reading so agy never blocks on a full pipe.
    let output = tokio::spawn(drain(stdout, stderr));
    match url {
        Some(url) => Ok(Session {
            id: Uuid::new_v4().to_string(),
            account_id,
            new_name,
            url,
            child,
            stdin,
            output,
        }),
        None => {
            let rest = output.await.unwrap_or_default();
            Err(agy::classify(&format!(
                "{}\n{rest}",
                String::from_utf8_lossy(&seen)
            )))
        }
    }
}

async fn read_url(stdout: &mut ChildStdout, seen: &mut Vec<u8>) -> Option<String> {
    let mut chunk = [0u8; 2048];
    loop {
        let read = stdout.read(&mut chunk).await.ok()?;
        if read == 0 {
            return None;
        }
        seen.extend_from_slice(&chunk[..read]);
        let text = String::from_utf8_lossy(seen);
        // Only accept a link that is already followed by whitespace, so a link
        // split across two reads is never cut short.
        if let Some((complete, _)) = text.rsplit_once(char::is_whitespace) {
            if let Some(url) = complete.split_whitespace().find(|w| is_google_sign_in(w)) {
                return Some(url.to_owned());
            }
        }
    }
}

fn is_google_sign_in(url: &str) -> bool {
    url.starts_with("https://accounts.google.com/")
}

async fn drain(mut stdout: ChildStdout, mut stderr: ChildStderr) -> String {
    let (mut out, mut err) = (Vec::new(), Vec::new());
    let _ = tokio::join!(stdout.read_to_end(&mut out), stderr.read_to_end(&mut err));
    format!(
        "{}\n{}",
        String::from_utf8_lossy(&out),
        String::from_utf8_lossy(&err)
    )
}

pub async fn open_browser(app: &Core) -> Result<()> {
    let guard = app.store();
    let session = guard.sign_in.lock().await;
    let url = &session
        .as_ref()
        .ok_or_else(|| Problem::new("sign_in_expired"))?
        .url;
    app.host()
        .open_page(url)
        .map_err(|e| Problem::with("browser", e))
}

/// Finish the sign-in. A failed attempt always needs a new link, because agy
/// exits after one code.
pub async fn finish(app: &Core, session_id: &str, code: &str) -> Result<String> {
    let code = code.trim();
    if code.is_empty() || code.chars().any(char::is_control) {
        return Err(Problem::new("bad_code"));
    }
    let mut session = {
        let guard = app.store();
        let mut slot = guard.sign_in.lock().await;
        match slot.take() {
            Some(session) if session.id == session_id => session,
            other => {
                *slot = other;
                return Err(Problem::new("sign_in_expired"));
            }
        }
    };
    let result = complete(app, &mut session, code).await;
    let _ = session.child.kill().await;
    if let Err(problem) = &result {
        if session.new_name.is_some() {
            app.store().discard_pending_home(&session.account_id);
        } else if problem.code == "already_added" {
            // agy already saved the wrong Google account in this home.
            let home = app.store().account_home(&session.account_id);
            let _ = accounts::remove_sign_in(&home);
            let _ = app.update(|data| {
                accounts::find_mut(data, &session.account_id)?.problem =
                    Some(Problem::new("signed_out"));
                Ok(())
            });
        }
    }
    result
}

async fn complete(app: &Core, session: &mut Session, code: &str) -> Result<String> {
    let line = format!("{code}\n");
    session
        .stdin
        .write_all(line.as_bytes())
        .await
        .map_err(|_| Problem::new("sign_in_expired"))?;
    let _ = session.stdin.flush().await;
    let status = tokio::time::timeout(Duration::from_secs(90), session.child.wait())
        .await
        .map_err(|_| Problem::new("timeout"))?
        .map_err(|e| Problem::with("agy_failed", e))?;
    if !status.success() {
        let text = (&mut session.output).await.unwrap_or_default();
        let mut problem = agy::classify(&text);
        if problem.code == "signed_out" {
            problem.code = "bad_code".into();
        }
        return Err(problem);
    }

    let id = session.account_id.clone();
    let home = app.store().account_home(&id);
    let email = agy::email(app, &home).await?;
    match &session.new_name {
        Some(name) => accounts::add(app, &id, name, &email)?,
        None => {
            desktop::forget_sign_in(&home);
            app.update(|data| {
                accounts::check_email(data, &id, &email)?;
                let account = accounts::find_mut(data, &id)?;
                // The numbers so far belong to the other Google account.
                if account.email.as_deref() != Some(email.as_str()) {
                    history::forget(&home);
                }
                account.email = Some(email);
                account.problem = None;
                account.told_problem = None;
                account.quota = None;
                agy::forget_models(&home);
                app.store().plan_checks.lock().unwrap().remove(&id);
                Ok(())
            })?
        }
    }
    app.store().confirm_home(&id);
    accounts::refresh_in_background(app, id.clone());
    Ok(id)
}

pub async fn cancel(app: &Core) {
    let session = app.store().sign_in.lock().await.take();
    if let Some(mut session) = session {
        let _ = session.child.kill().await;
        if session.new_name.is_some() {
            app.store().discard_pending_home(&session.account_id);
        }
    }
}
