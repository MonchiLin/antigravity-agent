//! What Antigravity Agent knows and does without a window: the saved data, how agy is
//! started for one account, and what can be read from its files. Nothing here depends on
//! Tauri, so the command line can use it, too.

pub mod agy;
pub mod alerts;
pub mod commits;
pub mod editors;
pub mod focus;
pub mod git;
pub mod history;
pub mod model;
pub mod proxy;
pub mod remote;
pub mod search;
pub mod share;
pub mod switch;
pub mod talks;
pub mod tasks;
pub mod usage;
