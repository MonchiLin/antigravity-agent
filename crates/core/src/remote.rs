//! Projects in WSL or on another computer. `agy` runs there, with a folder of its own
//! for each account. Sign-ins aren't copied: the user signs in there once, and the
//! account is confirmed each time before `agy` starts.

use base64::Engine;

use crate::agy;
use crate::core::Core;
use crate::lang::pick;
use crate::model::Account;
use crate::model::Problem;
use crate::model::Result;

/// Under the user's folder on the other system.
const FOLDER: &str = ".antigravity-agent/accounts";
const SSH: &str = "ssh://";
const TOOLS: [(&str, &str); 5] = [
    ("CARGO_HOME", ".cargo"),
    ("RUSTUP_HOME", ".rustup"),
    ("NPM_CONFIG_USERCONFIG", ".npmrc"),
    ("GOPATH", "go"),
    ("GRADLE_USER_HOME", ".gradle"),
];

#[derive(Debug, PartialEq)]
pub enum Place {
    Wsl { system: String, folder: String },
    Ssh { host: String, folder: String },
}

/// Where the project is, or nothing if it is on this computer.
pub fn place(path: &str) -> Option<Place> {
    if let Some(rest) = path.strip_prefix(SSH) {
        let (host, folder) = rest.split_once('/')?;
        // "/~" stands for the user's folder there.
        let folder = if folder == "~" || folder.starts_with("~/") {
            folder.to_owned()
        } else {
            format!("/{folder}")
        };
        return Some(Place::Ssh {
            host: host.to_owned(),
            folder,
        });
    }
    if !cfg!(windows) {
        return None;
    }
    let path = path.replace('/', "\\");
    let rest = path
        .strip_prefix(r"\\?\UNC\")
        .or_else(|| path.strip_prefix(r"\\"))?;
    let (server, rest) = rest.split_once('\\')?;
    if !["wsl.localhost", "wsl$"].contains(&server.to_lowercase().as_str()) {
        return None;
    }
    let (system, folder) = rest.split_once('\\').unwrap_or((rest, ""));
    Some(Place::Wsl {
        system: system.to_owned(),
        folder: format!("/{}", folder.replace('\\', "/")),
    })
}

/// The path of a project on another computer.
pub fn ssh_path(host: &str, folder: &str) -> Result<String> {
    let (host, folder) = (host.trim(), folder.trim());
    if !valid_host(host) {
        return Err(Problem::new("remote_host"));
    }
    let folder = match folder {
        "" | "~" | "~/" => "~",
        _ => folder.trim_end_matches('/'),
    };
    if folder.is_empty() || folder.chars().any(char::is_control) {
        return Err(Problem::new("remote_folder"));
    }
    if folder == "~" || folder.starts_with("~/") {
        return Ok(format!("{SSH}{host}/{folder}"));
    }
    if folder.starts_with('/') {
        return Ok(format!("{SSH}{host}{folder}"));
    }
    Err(Problem::new("remote_folder"))
}

/// A name from the SSH configuration, or an address with or without a user. Nothing
/// that ssh would take for an option.
fn valid_host(host: &str) -> bool {
    !host.is_empty()
        && !host.starts_with('-')
        && host
            .chars()
            .all(|c| c.is_alphanumeric() || "._-@:[]%".contains(c))
}

/// The program and arguments that open the project there.
pub fn command(
    place: &Place,
    account: &Account,
    args: &[&str],
    compact: Option<&str>,
    texts: &Texts,
) -> Result<(&'static str, Vec<String>)> {
    // Both only work on this computer. Leaving them out would use another network or
    // push as somebody else.
    if !account.proxy.is_empty() || account.ssh_key.is_some() {
        return Err(Problem::new("remote_local_only"));
    }
    let run = |folder: &str| {
        let script = script(folder, account, args, compact, texts);
        let encoded = base64::engine::general_purpose::STANDARD.encode(script);
        // Encoded, so that no shell on the way changes it, and not through a pipe,
        // because agy needs the terminal.
        format!("eval \"$(echo {encoded} | base64 -d)\"")
    };
    match place {
        Place::Wsl { system, folder } => {
            if system.is_empty() || system.starts_with('-') {
                return Err(Problem::new("remote_folder"));
            }
            let args = [
                "-d",
                system,
                "--cd",
                "~",
                "--exec",
                "sh",
                "-lc",
                &run(folder),
            ];
            Ok(("wsl.exe", args.map(str::to_owned).to_vec()))
        }
        Place::Ssh { host, folder } => {
            if !valid_host(host) {
                return Err(Problem::new("remote_host"));
            }
            let start = format!("exec sh -lc '{}'", run(folder));
            let args = ["-t", "--", host, &start];
            Ok(("ssh", args.map(str::to_owned).to_vec()))
        }
    }
}

pub struct Texts {
    pub missing: String,
    pub outdated: String,
    pub no_folder: String,
    pub sign_in: String,
    pub wrong: String,
    pub stopped: String,
}

fn script(
    folder: &str,
    account: &Account,
    args: &[&str],
    compact: Option<&str>,
    texts: &Texts,
) -> String {
    let folder = match folder.strip_prefix('~') {
        Some(rest) => format!("\"$HOME\"{}", quote(rest)),
        None => quote(folder),
    };
    let say = |text: &str| format!("printf '%s\\n' {}", quote(text));
    let mut lines = vec![
        "leave() { exec \"${SHELL:-/bin/sh}\"; }".to_owned(),
        format!("unset {}", agy::UNSET.join(" ")),
        "agy=$(command -v agy) || agy=$HOME/.local/bin/agy".to_owned(),
        format!("[ -x \"$agy\" ] || {{ {}; leave; }}", say(&texts.missing)),
        // Without this switch agy would use the sign-in all accounts share there.
        format!(
            "grep -q {} \"$agy\" || {{ {}; leave; }}",
            agy::FILE_STORAGE,
            say(&texts.outdated)
        ),
        format!("cd {folder} || {{ {}; leave; }}", say(&texts.no_folder)),
        format!("own=$HOME; home=$HOME/{FOLDER}/{}", quote(&account.id)),
        "(umask 077; mkdir -p \"$home\") || leave".to_owned(),
        format!(
            "run() {{ HOME=\"$home\" {}=true AGY_CLI_DISABLE_AUTO_UPDATE=true \"$agy\" \"$@\"; }}",
            agy::FILE_STORAGE
        ),
    ];
    // Whole words, so that one address can't pass for a longer one.
    let same = account.email.as_deref().map_or_else(
        || "cat >/dev/null".to_owned(),
        |email| {
            format!(
                "tr -s ' <>(),;:' '\\n' | sed 's/\\.$//' | grep -qixF -- {}",
                quote(email)
            )
        },
    );
    lines.push(format!(
        "right() {{ status=$(run login --status 2>&1) && printf '%s\\n' \"$status\" | {same}; }}"
    ));
    lines.push(format!(
        "right || {{ {}; run login --no-browser; right || {{ {}; printf '%s\\n' \"$status\"; {}; leave; }}; }}",
        say(&texts.sign_in),
        say(&texts.wrong),
        say(&texts.stopped)
    ));
    if account.share_dev_config || !account.git_name.is_empty() || !account.git_email.is_empty() {
        lines.push(git(account));
        lines.push("export GIT_CONFIG_GLOBAL=\"$home/account.gitconfig\"".to_owned());
    }
    if account.share_dev_config {
        // These tools look in the user's folder, which is another one for agy.
        for (key, name) in TOOLS {
            lines.push(format!(
                "[ -n \"${key}\" ] || {{ [ -e \"$own/{name}\" ] && export {key}=\"$own/{name}\"; }}"
            ));
        }
    }
    let args: String = args.iter().map(|arg| format!(" {}", quote(arg))).collect();
    if let Some(at) = compact {
        lines.push(format!("export {}={}", agy::COMPACT, quote(at)));
    }
    lines.push(format!("run{args}"));
    // The shell that stays open is the user's own again.
    lines.push(format!("unset GIT_CONFIG_GLOBAL {}; leave", agy::COMPACT));
    lines.join("\n")
}

/// Writes the account's Git configuration, which starts with the user's own.
fn git(account: &Account) -> String {
    let value = |text: &str| {
        let text = text.replace('\\', "\\\\").replace('"', "\\\"");
        quote(&format!("\"{text}\""))
    };
    let mut parts = Vec::new();
    if account.share_dev_config {
        parts.push(
            "for file in .config/git/config .gitconfig; do [ -f \"$own/$file\" ] && printf '[include]\\n\\tpath = \"%s\"\\n' \"$own/$file\"; done"
                .to_owned(),
        );
    }
    for (key, text) in [("name", &account.git_name), ("email", &account.git_email)] {
        if !text.is_empty() {
            parts.push(format!(
                "printf '[user]\\n\\t{key} = %s\\n' {}",
                value(text)
            ));
        }
    }
    format!("{{ {}; }} > \"$home/account.gitconfig\"", parts.join("; "))
}

fn quote(text: &str) -> String {
    format!("'{}'", text.replace('\'', r"'\''"))
}

/// What the terminal says, in the user's language.
pub fn texts(app: &Core, account: &Account) -> Texts {
    let name = &account.name;
    Texts {
        missing: pick(app, [
            "agy isn't installed on this system. Install it: https://antigravity.google/download",
            "这个系统里没有安装 agy，请先安装：https://antigravity.google/download",
            "這個系統裡沒有安裝 agy，請先安裝：https://antigravity.google/download",
        ]).to_owned(),
        outdated: pick(app, [
            "agy on this system can't keep accounts apart. Update it with: agy update",
            "这个系统里的 agy 不能把账号分开，请更新：agy update",
            "這個系統裡的 agy 不能把帳號分開，請更新：agy update",
        ]).to_owned(),
        no_folder: pick(app, [
            "The project's folder wasn't found on this system.",
            "这个系统里找不到项目文件夹。",
            "這個系統裡找不到專案資料夾。",
        ]).to_owned(),
        sign_in: pick(app, [
            format!("Sign in to “{name}” on this system. You only need to do this once."),
            format!("请在这个系统里登录“{name}”，只需要登录一次。"),
            format!("請在這個系統裡登入「{name}」，只需要登入一次。"),
        ]),
        wrong: pick(app, [
            format!("This isn't the Google account of “{name}”:"),
            format!("登录的不是“{name}”的 Google 账号："),
            format!("登入的不是「{name}」的 Google 帳號："),
        ]),
        stopped: pick(app, [
            "agy wasn't started. Open the project again to sign in to the right account.",
            "没有启动 agy。请重新打开项目，登录正确的账号。",
            "沒有啟動 agy。請重新開啟專案，登入正確的帳號。",
        ]).to_owned(),
    }
}
