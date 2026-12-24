//! Looks once a day for the newest table of prices, where the source code is, and for the
//! newest version of agy, where Google publishes it. Neither is told anything about the user.

use std::time::{Duration, Instant};

use antigravity_agent_core::agy::{released, RELEASES};
use antigravity_agent_core::prices::{keep, MOST, SOURCE};
use reqwest::redirect::Policy;
use tauri::{AppHandle, Emitter};

use crate::store::{publish, store};

const EVERY: Duration = Duration::from_secs(24 * 60 * 60);
/// After a failed try, perhaps without a connection.
const AGAIN: Duration = Duration::from_secs(60 * 60);
const LONGEST: Duration = Duration::from_secs(20);

/// Never ends. Only asks while the user lets the app look for updates.
pub async fn follow(app: AppHandle) {
    // Leaves the start to more important things.
    tokio::time::sleep(Duration::from_secs(40)).await;
    let mut next = Instant::now();
    let mut next_agy = next;
    let later = |worked: bool| Instant::now() + if worked { EVERY } else { AGAIN };
    loop {
        let wanted = store(&app).data().settings.check_updates;
        if wanted && Instant::now() >= next {
            let text = read().await;
            next = later(text.is_some());
            if text.is_some_and(|text| keep(&store(&app).root, &text)) {
                let _ = app.emit("prices", ());
            }
        }
        if wanted && Instant::now() >= next_agy {
            let newest = newest_agy().await;
            next_agy = later(newest.is_some());
            if newest.is_some() {
                *store(&app).newest_agy.lock().unwrap() = newest;
                publish(&app);
            }
        }
        tokio::time::sleep(Duration::from_secs(60)).await;
    }
}

/// The page answers with the address of the newest version. It isn't followed.
async fn newest_agy() -> Option<String> {
    let client = client()?.redirect(Policy::none()).build().ok()?;
    let answer = client.head(RELEASES).send().await.ok()?;
    released(answer.headers().get("location")?.to_str().ok()?)
}

fn client() -> Option<reqwest::ClientBuilder> {
    // The updater uses the same kind of connection, but may not have made one yet. The
    // other provider would add a second library for the same thing.
    #[allow(deprecated)]
    if rustls::crypto::CryptoProvider::get_default().is_none() {
        let _ = rustls::crypto::ring::default_provider().install_default();
    }
    Some(reqwest::Client::builder().timeout(LONGEST).https_only(true))
}

async fn read() -> Option<Vec<u8>> {
    let client = client()?.build().ok()?;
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
