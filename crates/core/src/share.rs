//! Lets an account use the skills, plugins and MCP servers the user already has.
//!
//! Antigravity reads `skills.json` and `plugins.json` from the config folder and
//! loads the folders they list. Nothing is copied or linked, so removing an
//! account can't touch the originals, and new skills show up by themselves.
//!
//! MCP servers have no such list. The chosen ones are copied into the account's
//! own file and brought up to date before the account is opened.

use std::fs;
use std::io;
use std::path::Path;

use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};

use crate::model::{Account, Problem, Result};

#[derive(Clone, Copy)]
pub enum Shared {
    Skills,
    Plugins,
}

impl Shared {
    fn name(self) -> &'static str {
        match self {
            Shared::Skills => "skills",
            Shared::Plugins => "plugins",
        }
    }
}

/// Adds or removes the user's own folder. Entries the user or a client added to
/// the account's file stay as they are.
pub fn set(home: &Path, real_home: &Path, what: Shared, on: bool) -> Result<()> {
    let config = home.join(".gemini/config");
    let file = config.join(format!("{}.json", what.name()));
    let source = real_home.join(".gemini/config").join(what.name());
    // Antigravity's own examples use forward slashes, also on Windows.
    let source = source.to_string_lossy().replace('\\', "/");
    change(&config, &file, &source, on).map_err(|e| Problem::with("share_failed", e))
}

fn change(config: &Path, file: &Path, source: &str, on: bool) -> io::Result<()> {
    let mut root = read(file)?;
    let entries = root.entry("entries").or_insert_with(|| json!([]));
    let Some(entries) = entries.as_array_mut() else {
        return Err(io::Error::new(
            io::ErrorKind::InvalidData,
            "\"entries\" is not a list",
        ));
    };
    entries.retain(|entry| entry["path"] != source);
    if on {
        entries.push(json!({ "path": source }));
    }
    let empty = entries.is_empty() && root.len() == 1;
    if empty {
        return match fs::remove_file(file) {
            Err(e) if e.kind() != io::ErrorKind::NotFound => Err(e),
            _ => Ok(()),
        };
    }
    fs::create_dir_all(config)?;
    write(file, &root)
}

/// A missing or empty file is a valid, empty configuration.
pub(crate) fn read(file: &Path) -> io::Result<Map<String, Value>> {
    match fs::read(file) {
        Ok(bytes) if bytes.trim_ascii().is_empty() => Ok(Map::new()),
        Ok(bytes) => Ok(serde_json::from_slice(&bytes)?),
        Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(Map::new()),
        Err(e) => Err(e),
    }
}

pub(crate) fn write(file: &Path, root: &Map<String, Value>) -> io::Result<()> {
    let next = file.with_extension("json.tmp");
    fs::write(&next, serde_json::to_vec_pretty(root)?)?;
    #[cfg(unix)]
    {
        // MCP servers can contain keys.
        use std::os::unix::fs::PermissionsExt;
        fs::set_permissions(&next, fs::Permissions::from_mode(0o600))?;
    }
    fs::rename(next, file)
}

const MCP: &str = ".gemini/config/mcp_config.json";
const SERVERS: &str = "mcpServers";
const DISABLED: &str = "disabled";

/// Describes one of the user's MCP servers without any of its values.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct McpServer {
    pub name: String,
    pub remote: bool,
    pub may_have_secrets: bool,
    /// The account has its own server with this name, which is never replaced.
    pub taken: bool,
}

pub fn mcp_servers(home: &Path, real_home: &Path, shared: &[String]) -> Result<Vec<McpServer>> {
    let list = || -> io::Result<Vec<McpServer>> {
        let own = servers(&read(&home.join(MCP))?);
        let theirs = servers(&read(&real_home.join(MCP))?);
        Ok(theirs
            .into_iter()
            .map(|(name, server)| McpServer {
                remote: server.get("command").is_none(),
                may_have_secrets: may_have_secrets(&server),
                taken: own.contains_key(&name) && !shared.contains(&name),
                name,
            })
            .collect())
    };
    list().map_err(|e| Problem::with("mcp_failed", e))
}

fn servers(root: &Map<String, Value>) -> Map<String, Value> {
    root.get(SERVERS)
        .and_then(Value::as_object)
        .cloned()
        .unwrap_or_default()
}

/// Keys are normally in these places. Arguments and addresses can hold them too.
fn may_have_secrets(server: &Value) -> bool {
    let filled = |key: &str| {
        server[key]
            .as_object()
            .is_some_and(|values| !values.is_empty())
    };
    let suspicious = |text: &str| {
        let text = text.to_lowercase();
        ["key", "token", "secret", "password", "auth", "?", "@"]
            .iter()
            .any(|hint| text.contains(hint))
    };
    filled("env")
        || filled("headers")
        || ["url", "serverUrl"]
            .iter()
            .any(|key| server[*key].as_str().is_some_and(suspicious))
        || server["args"]
            .as_array()
            .is_some_and(|args| args.iter().filter_map(Value::as_str).any(suspicious))
}

/// Makes the account's shared servers match `wanted` and returns the ones that
/// are shared now. The account's own servers stay as they are.
pub fn set_mcp(
    home: &Path,
    real_home: &Path,
    shared: &[String],
    wanted: &[String],
) -> Result<Vec<String>> {
    let apply = || -> io::Result<Vec<String>> {
        let theirs = servers(&read(&real_home.join(MCP))?);
        let file = home.join(MCP);
        let before = read(&file)?;
        let mut own = servers(&before);
        let earlier = own.clone();
        own.retain(|name, _| !shared.contains(name));
        let mut now = Vec::new();
        for name in wanted {
            if let (Some(server), false) = (theirs.get(name), own.contains_key(name)) {
                let mut server = server.clone();
                // Whether it is on is up to the account once it has the server.
                if let (Some(earlier), Some(server)) = (earlier.get(name), server.as_object_mut()) {
                    match earlier.get(DISABLED) {
                        Some(off) => server.insert(DISABLED.into(), off.clone()),
                        None => server.remove(DISABLED),
                    };
                }
                own.insert(name.clone(), server);
                now.push(name.clone());
            }
        }
        let mut root = before.clone();
        root.insert(SERVERS.into(), Value::Object(own));
        if root != before && !(before.is_empty() && now.is_empty()) {
            fs::create_dir_all(home.join(".gemini/config"))?;
            write(&file, &root)?;
        }
        Ok(now)
    };
    apply().map_err(|e| Problem::with("mcp_failed", e))
}

/// Picks up changes the user made to a shared server, such as a new key. A
/// server removed inside the account stays removed.
pub fn refresh_mcp(home: &Path, real_home: &Path, account: &Account) -> Result<()> {
    if account.shared_mcp.is_empty() {
        return Ok(());
    }
    let own = read(&home.join(MCP)).map_err(|e| Problem::with("mcp_failed", e))?;
    let own = servers(&own);
    let kept: Vec<String> = account
        .shared_mcp
        .iter()
        .filter(|name| own.contains_key(*name))
        .cloned()
        .collect();
    set_mcp(home, real_home, &kept, &kept).map(drop)
}

/// An MCP server as the user describes it. Its values are saved for agy and never go back
/// to the window.
#[derive(Deserialize)]
pub struct NewServer {
    pub name: String,
    /// A program, or an address that starts with http.
    pub target: String,
    /// One for each line, so spaces need no quotes.
    pub args: String,
    /// `NAME=value` for a program, `Name: value` for an address, one for each line.
    pub values: String,
}

/// The server in agy's own format. The problem names the line, but not what is in it,
/// because it can be a key.
fn describe(new: &NewServer) -> Result<Value> {
    let target = new.target.trim();
    if target.is_empty() || target.chars().any(char::is_control) {
        return Err(Problem::new("server_target"));
    }
    let remote = ["http://", "https://"]
        .iter()
        .any(|start| target.to_lowercase().starts_with(start));
    let mut values = Map::new();
    for (i, line) in new.values.lines().enumerate() {
        let line = line.trim();
        if line.is_empty() {
            continue;
        }
        let split = if remote { ':' } else { '=' };
        let pair = line
            .split_once(split)
            .map(|(name, value)| (name.trim(), value.trim()))
            .filter(|(name, _)| !name.is_empty() && !name.contains(char::is_whitespace));
        let Some((name, value)) = pair else {
            return Err(Problem::with("server_values", i + 1));
        };
        values.insert(name.to_owned(), value.into());
    }
    let mut server = Map::new();
    if remote {
        server.insert("serverUrl".into(), target.into());
    } else {
        let args: Vec<&str> = new
            .args
            .lines()
            .map(str::trim)
            .filter(|a| !a.is_empty())
            .collect();
        server.insert("command".into(), target.into());
        if !args.is_empty() {
            server.insert("args".into(), args.into());
        }
    }
    if !values.is_empty() {
        server.insert(if remote { "headers" } else { "env" }.into(), values.into());
    }
    Ok(Value::Object(server))
}

/// Adds a server to the account. Written here instead of with `agy mcp add`, because every
/// program on the computer can read the arguments of a command, and these can hold keys.
pub fn add_server(home: &Path, new: &NewServer) -> Result<()> {
    let name = new.name.trim();
    let allowed = |c: char| c.is_alphanumeric() || "-_. ".contains(c);
    if name.is_empty() || name.len() > 64 || name.starts_with('-') || !name.chars().all(allowed) {
        return Err(Problem::new("server_name"));
    }
    let server = describe(new)?;
    let failed = |e| Problem::with("mcp_failed", e);
    let file = home.join(MCP);
    let mut root = read(&file).map_err(failed)?;
    let mut own = servers(&root);
    if own.contains_key(name) {
        return Err(Problem::with("server_taken", name));
    }
    own.insert(name.to_owned(), server);
    root.insert(SERVERS.into(), own.into());
    fs::create_dir_all(home.join(".gemini/config")).map_err(failed)?;
    write(&file, &root).map_err(failed)
}

pub fn remove_server(home: &Path, name: &str) -> Result<()> {
    let failed = |e| Problem::with("mcp_failed", e);
    let file = home.join(MCP);
    let mut root = read(&file).map_err(failed)?;
    let mut own = servers(&root);
    if own.remove(name).is_none() {
        return Err(Problem::new("extra_missing"));
    }
    root.insert(SERVERS.into(), own.into());
    write(&file, &root).map_err(failed)
}

/// Something an account has, by name only.
#[derive(Debug, Clone, Serialize)]
pub struct Extra {
    pub name: String,
    pub on: bool,
    /// Comes from the user's own Antigravity.
    pub shared: bool,
}

/// The MCP servers the account has now. Their values stay here.
pub fn account_servers(home: &Path, shared: &[String]) -> Result<Vec<Extra>> {
    let root = read(&home.join(MCP)).map_err(|e| Problem::with("mcp_failed", e))?;
    Ok(servers(&root)
        .into_iter()
        .map(|(name, server)| Extra {
            on: server.get(DISABLED) != Some(&Value::Bool(true)),
            shared: shared.contains(&name),
            name,
        })
        .collect())
}

/// Skills in the account's own folders and in those it was pointed at.
pub fn account_skills(home: &Path) -> Result<Vec<Extra>> {
    let config = home.join(".gemini/config");
    let listed = read(&config.join("skills.json")).map_err(|e| Problem::with("share_failed", e))?;
    let own = [
        config.join("skills"),
        home.join(".gemini/antigravity-cli/skills"),
    ];
    let listed = listed
        .get("entries")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(|entry| entry["path"].as_str())
        .map(std::path::PathBuf::from);
    let mut found: Vec<Extra> = Vec::new();
    for (folder, shared) in own
        .map(|f| (f, false))
        .into_iter()
        .chain(listed.map(|f| (f, true)))
    {
        for entry in fs::read_dir(folder).into_iter().flatten().flatten() {
            let name = entry.file_name().to_string_lossy().into_owned();
            // The first one with a name is the one Antigravity uses.
            if entry.path().join("SKILL.md").is_file() && !found.iter().any(|f| f.name == name) {
                found.push(Extra {
                    name,
                    on: true,
                    shared,
                });
            }
        }
    }
    found.sort_by_key(|skill| skill.name.to_lowercase());
    Ok(found)
}

/// The only settings a new account takes over. Permissions, automatic execution
/// and file access are left out on purpose: each account decides those itself.
const THEME: &[&str] = &["themeMode", "customThemeSeedsLight", "customThemeSeedsDark"];
const TEXT: &[&str] = &["jetski.fontSize", "jetski.contrast"];

/// Gives a new account the look of the user's own app. Settings the account
/// already has stay as they are.
pub fn copy_appearance(
    home: &Path,
    real_home: &Path,
    app_data: &Path,
    real_app_data: &Path,
) -> io::Result<()> {
    const CONFIG: &str = ".gemini/config/config.json";
    const USER: &str = "userSettings";
    let settings = |root: &Map<String, Value>| {
        root.get(USER)
            .and_then(Value::as_object)
            .cloned()
            .unwrap_or_default()
    };

    let file = home.join(CONFIG);
    let mut root = read(&file)?;
    let mut own = settings(&root);
    if fill(&mut own, &settings(&read(&real_home.join(CONFIG))?), THEME) {
        root.insert(USER.into(), Value::Object(own));
        fs::create_dir_all(home.join(".gemini/config"))?;
        write(&file, &root)?;
    }

    let file = app_data.join("app_storage.json");
    let mut own = read(&file)?;
    if fill(
        &mut own,
        &read(&real_app_data.join("app_storage.json"))?,
        TEXT,
    ) {
        fs::create_dir_all(app_data)?;
        write(&file, &own)?;
    }
    Ok(())
}

/// Leaves updating to the user's own app. All accounts share one installation,
/// so an update started from one window would close the others and could restart
/// without the account's own data folder.
pub fn stop_updates(app_data: &Path) -> io::Result<()> {
    const UPDATES: &str = "autoCheckForUpdates";
    let file = app_data.join("app_storage.json");
    let mut own = read(&file)?;
    // The app keeps its settings as text.
    if own.get(UPDATES).and_then(Value::as_str) == Some("false") {
        return Ok(());
    }
    own.insert(UPDATES.into(), "false".into());
    fs::create_dir_all(app_data)?;
    write(&file, &own)
}

fn fill(own: &mut Map<String, Value>, theirs: &Map<String, Value>, keys: &[&str]) -> bool {
    let mut changed = false;
    for key in keys {
        if let (Some(value), false) = (theirs.get(*key), own.contains_key(*key)) {
            own.insert((*key).into(), value.clone());
            changed = true;
        }
    }
    changed
}
