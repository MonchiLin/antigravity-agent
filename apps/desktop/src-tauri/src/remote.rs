//! Projects in WSL or on another computer. `agy` runs there, with a folder of its own
//! for each account. Sign-ins aren't copied: the user signs in there once, and the
//! account is confirmed each time before `agy` starts.

pub use antigravity_agent_core::remote::*;
use tauri::AppHandle;

use crate::lang::pick;
use crate::model::Account;

/// What the terminal says, in the user's language.
pub fn texts(app: &AppHandle, account: &Account) -> Texts {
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
