//! Accounts in the saved data.

use std::path::Path;

use crate::model::{Account, Data};
use crate::switch;

/// The account whose folder the path is in. The innermost folder decides.
pub fn for_folder<'a>(data: &'a Data, path: &str) -> Option<&'a Account> {
    let path = switch::plain(Path::new(path));
    data.accounts
        .iter()
        .flat_map(|account| account.folders.iter().map(move |folder| (account, folder)))
        .filter_map(|(account, folder)| {
            let folder = switch::plain(Path::new(folder));
            let rest = path.strip_prefix(&folder)?;
            // "work" must not match "workshop".
            (rest.is_empty() || rest.starts_with('/') || folder.ends_with('/'))
                .then_some((account, folder.len()))
        })
        .max_by_key(|(_, length)| *length)
        .map(|(account, _)| account)
}
