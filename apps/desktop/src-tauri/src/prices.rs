//! Reads the newest table of prices once a day, from where the source code is.

use std::time::{Duration, Instant};

use antigravity_agent_core::prices::{keep, MOST, SOURCE};
use tauri::{AppHandle, Emitter};

use crate::store::store;

const EVERY: Duration = Duration::from_secs(24 * 60 * 60);
/// After a failed try, perhaps without a connection.
const AGAIN: Duration = Duration::from_secs(60 * 60);
const LONGEST: Duration = Duration::from_secs(20);

/// Never ends. Only asks while the user lets the app look for updates.
pub async fn follow(app: AppHandle) {
    // Leaves the start to more important things.
    tokio::time::sleep(Duration::from_secs(40)).await;
    let mut next = Instant::now();
    loop {
        if Instant::now() >= next && store(&app).data().settings.check_updates {
            let text = read().await;
            next = Instant::now() + if text.is_some() { EVERY } else { AGAIN };
            if text.is_some_and(|text| keep(&store(&app).root, &text)) {
                let _ = app.emit("prices", ());
            }
        }
        tokio::time::sleep(Duration::from_secs(60)).await;
    }
}

async fn read() -> Option<Vec<u8>> {
    // The updater uses the same kind of connection, but may not have made one yet. The
    // other provider would add a second library for the same thing.
    #[allow(deprecated)]
    if rustls::crypto::CryptoProvider::get_default().is_none() {
        let _ = rustls::crypto::ring::default_provider().install_default();
    }
    let client = reqwest::Client::builder()
        .timeout(LONGEST)
        .https_only(true)
        .build()
        .ok()?;
    let mut answer = client
        .get(SOURCE)
        .send()
        .await
        .ok()?
        .error_for_status()
        .ok()?;
    let mut text = Vec::new();
    while let Some(part) = answer.chunk().await.ok()? {
        text.extend_from_slice(&part);
        if text.len() > MOST {
            return None;
        }
    }
    Some(text)
}
