//! What the app can be told when it is started: by a shortcut, or by the command line.

/// Followed by the account's ID.
pub const ACCOUNT: &str = "--open-account=";
/// Followed by the project's ID.
pub const PROJECT: &str = "--open-project=";
/// Followed by an account's ID, together with the folder that should use it.
pub const USE: &str = "--use-account=";
pub const FOLDER: &str = "--folder=";
