//! Sends everything of one account through its own proxy.
//!
//! agy and the desktop app follow the usual variables. When the proxy doesn't
//! answer they fail instead of going around it, which is what separate networks
//! are for.

use std::ffi::OsString;

use tauri::Url;

use crate::model::{Problem, Result};

/// Programs look for different spellings, so all of them are set. Windows treats
/// the two cases as the same variable.
const NAMES: &[&str] = &[
    "HTTPS_PROXY",
    "HTTP_PROXY",
    "ALL_PROXY",
    "https_proxy",
    "http_proxy",
    "all_proxy",
];
/// agy and the app talk to their own services on this computer.
const LOCAL: &str = "localhost,127.0.0.1,::1";

pub fn environment(proxy: &str) -> Vec<(&'static str, OsString)> {
    if proxy.is_empty() {
        return Vec::new();
    }
    NAMES
        .iter()
        .map(|name| (*name, OsString::from(proxy)))
        .chain([("NO_PROXY", LOCAL.into()), ("no_proxy", LOCAL.into())])
        .collect()
}

pub fn valid(text: &str) -> Result<String> {
    let text = text.trim();
    if text.is_empty() {
        return Ok(String::new());
    }
    // "host:port" is how most people know their proxy.
    let text = if text.contains("://") {
        text.to_owned()
    } else {
        format!("http://{text}")
    };
    let invalid = || Problem::new("proxy_invalid");
    let url = Url::parse(&text).map_err(|_| invalid())?;
    let known = ["http", "https", "socks5", "socks5h"].contains(&url.scheme());
    let plain =
        ["", "/"].contains(&url.path()) && url.query().is_none() && url.fragment().is_none();
    if !known
        || !plain
        || url.host_str().is_none_or(str::is_empty)
        || url.port_or_known_default().is_none()
    {
        return Err(invalid());
    }
    Ok(url.as_str().trim_end_matches('/').to_owned())
}
