use std::collections::{BTreeMap, HashMap};
use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};

use crate::again::Again;
use crate::alerts::{is_past, Alert};
use crate::messages::Message;
use crate::switch::Mode;
use crate::talks::Away;
use crate::tasks::Task;

pub fn now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or_default()
}

/// An error the interface can translate. `code` is stable; `detail` is raw text
/// from the system or from agy.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Problem {
    pub code: String,
    pub detail: Option<String>,
    /// Google's page for solving it. It can identify the account, so it stays in
    /// memory: never saved, and never sent to the interface.
    #[serde(skip)]
    pub link: Option<String>,
}

pub type Result<T> = std::result::Result<T, Problem>;

impl Problem {
    pub fn new(code: &str) -> Self {
        Self {
            code: code.into(),
            detail: None,
            link: None,
        }
    }

    pub fn with(code: &str, detail: impl ToString) -> Self {
        Self {
            code: code.into(),
            detail: Some(detail.to_string()),
            link: None,
        }
    }

    /// Signing in again is what solves it.
    pub fn needs_sign_in(&self) -> bool {
        ["signed_out", "wrong_account"].contains(&self.code.as_str())
    }

    /// A connection that is down says nothing about the account.
    pub fn is_offline(&self) -> bool {
        ["network", "proxy", "timeout"].contains(&self.code.as_str())
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Account {
    pub id: String,
    pub name: String,
    pub email: Option<String>,
    #[serde(default)]
    pub note: String,
    /// To find several accounts at once.
    #[serde(default)]
    pub tags: Vec<String>,
    pub color: u8,
    /// Point git, cargo, npm and similar tools at the user's real configuration.
    pub share_dev_config: bool,
    /// Link the real `~/.ssh` into the account's home.
    pub share_ssh: bool,
    /// Load the user's own skills and plugins as well as the account's.
    #[serde(default)]
    pub share_skills: bool,
    #[serde(default)]
    pub share_plugins: bool,
    /// Names of the user's MCP servers that were copied into the account.
    #[serde(default)]
    pub shared_mcp: Vec<String>,
    /// Used for commits instead of the user's own name and address.
    #[serde(default)]
    pub git_name: String,
    #[serde(default)]
    pub git_email: String,
    /// The private key Git connects with. Only the path is kept.
    #[serde(default)]
    pub ssh_key: Option<String>,
    /// Address of the proxy everything of this account goes through, or empty for
    /// the computer's own setting. Can contain a password.
    #[serde(default)]
    pub proxy: String,
    /// Projects added from inside these folders use this account.
    #[serde(default)]
    pub folders: Vec<String>,
    /// Set aside by the user: keeps everything, but does nothing by itself and
    /// can't be opened.
    #[serde(default)]
    pub paused: bool,
    pub created_at: u64,
    /// When its desktop app or one of its projects was last opened from here.
    #[serde(default)]
    pub last_used_at: Option<u64>,
    /// The plan as agy names it, such as "Google AI Pro".
    #[serde(default)]
    pub plan: Option<Plan>,
    /// What the user pays for the plan. Never guessed.
    #[serde(default)]
    pub price: Option<PlanPrice>,
    /// AI credits left, for accounts that have any.
    #[serde(default)]
    pub credits: Option<f64>,
    /// Latest confirmed status of AI credits (available balance, unsupported plan, or unreadable).
    #[serde(default)]
    pub credits_state: Option<CreditsState>,
    /// Whether the low AI credits notification has already fired for the current drop.
    #[serde(default)]
    pub credits_alerted: bool,
    #[serde(default)]
    pub quota: Option<Quota>,
    /// What the user was already told about the current quota.
    #[serde(default)]
    pub alerts: Vec<Alert>,
    /// The problem the user was already told about, until the account works again.
    #[serde(default)]
    pub told_problem: Option<String>,
    #[serde(default)]
    pub problem: Option<Problem>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Plan {
    pub id: String,
    pub name: String,
}

/// Latest status of an account's AI credits check.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", tag = "kind")]
pub enum CreditsState {
    Available {
        amount: f64,
        #[serde(rename = "checkedAt")]
        checked_at: u64,
    },
    Unsupported {
        #[serde(rename = "checkedAt")]
        checked_at: u64,
    },
    Unreadable {
        #[serde(rename = "checkedAt")]
        checked_at: u64,
    },
}

/// What the user can change about an account.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AccountEdit {
    pub name: String,
    pub color: u8,
    pub note: String,
    pub tags: Vec<String>,
    pub share_dev_config: bool,
    pub share_ssh: bool,
    pub share_skills: bool,
    pub share_plugins: bool,
    pub shared_mcp: Vec<String>,
    pub git_name: String,
    pub git_email: String,
    pub ssh_key: Option<String>,
    pub proxy: String,
    pub folders: Vec<String>,
    pub price: Option<PlanPrice>,
}

/// For a month.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct PlanPrice {
    pub amount: f64,
    /// In Chinese yuan instead of US dollars.
    pub yuan: bool,
}

impl PlanPrice {
    /// Nothing for a number that can't be a price.
    pub fn valid(self) -> Option<Self> {
        (self.amount > 0.0 && self.amount <= 1_000_000.0).then_some(self)
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Quota {
    pub groups: Vec<QuotaGroup>,
    pub updated_at: u64,
}

/// Less than this is shown as 0%.
pub const USED_UP: f64 = 0.01;

impl Quota {
    /// Only the groups of models the user cares about. Others keep being saved,
    /// so changing the choice shows them at once.
    /// An account that has no other models keeps what it has.
    pub fn without(&self, hidden: &[String]) -> Self {
        let mut shown = self.clone();
        shown.groups.retain(|group| !hidden.contains(&group.name));
        if shown.groups.is_empty() {
            return self.clone();
        }
        shown
    }

    /// Whether some limit has started over since this was checked.
    pub fn has_reset(&self) -> bool {
        self.groups
            .iter()
            .flat_map(|g| &g.buckets)
            .any(|b| is_past(b.resets_at.as_deref()))
    }

    /// The tightest limit decides whether the account can still be used.
    pub fn lowest(&self) -> Option<f64> {
        self.groups
            .iter()
            .flat_map(|g| &g.buckets)
            // After its reset the old number says nothing any more.
            .filter(|b| !is_past(b.resets_at.as_deref()))
            .map(|b| b.remaining)
            .min_by(f64::total_cmp)
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct QuotaGroup {
    pub name: String,
    pub buckets: Vec<QuotaBucket>,
}

impl QuotaGroup {
    /// Whether the limit can't be used, whatever is left of it, because the weekly one of
    /// the same models is used up.
    pub fn is_blocked(&self, bucket: &QuotaBucket) -> bool {
        bucket.window != "weekly"
            && self.buckets.iter().any(|week| {
                week.window == "weekly"
                    && week.remaining < USED_UP
                    && !is_past(week.resets_at.as_deref())
            })
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QuotaBucket {
    pub id: String,
    pub name: String,
    pub window: String,
    pub remaining: f64,
    pub resets_at: Option<String>,
    /// When it is used up at the recent pace, if that is before the reset. In seconds
    /// since 1970.
    #[serde(default)]
    pub runs_out: Option<u64>,
    /// The recent pace: which part of the whole is used in a day. Unknown while there is
    /// too little to go by.
    #[serde(default)]
    pub pace: Option<f64>,
    /// When Google gave back what was used before the reset, in seconds since 1970. It is
    /// the time of the last check before that.
    #[serde(default)]
    pub refilled: Option<u64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Project {
    pub id: String,
    pub name: String,
    pub path: String,
    pub account_id: Option<String>,
    pub last_opened_at: Option<u64>,
    /// Listed before the others.
    #[serde(default)]
    pub pinned: bool,
    /// To find several projects at once.
    #[serde(default)]
    pub tags: Vec<String>,
    /// The model agy starts with. Without one it uses its own default.
    #[serde(default)]
    pub model: Option<Model>,
    #[serde(default)]
    pub mode: Option<PermissionMode>,
    /// How much the model thinks. Only without a chosen model, whose name says it already.
    #[serde(default)]
    pub effort: Option<Effort>,
    /// agy opens with its Remote Control, so the conversation can go on elsewhere. Not in
    /// backups, because it lets others with the account work on this computer.
    #[serde(default)]
    pub remote_control: bool,
    /// How full the context may be, in percent, before agy sums up the conversation.
    #[serde(default)]
    pub compact_at: Option<u8>,
    /// The custom agent new conversations begin with.
    #[serde(default)]
    pub agent: Option<String>,
    /// agy runs its commands in its own sandbox.
    #[serde(default)]
    pub sandbox: bool,
    /// Folders agy may work in besides the project's. Not in backups, because on another
    /// computer they may hold something else.
    #[serde(default)]
    pub more_folders: Vec<String>,
    /// More arguments for agy, as the user typed them.
    #[serde(default)]
    pub args: String,
}

/// Only the id says which one it is. Google changes the names.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Model {
    pub id: String,
    pub name: String,
}

/// agy's own modes. Skipping every confirmation isn't one of them, and isn't
/// offered here either.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum PermissionMode {
    Plan,
    AcceptEdits,
    Auto,
}

impl PermissionMode {
    pub fn flag(self) -> &'static str {
        match self {
            Self::Plan => "plan",
            Self::AcceptEdits => "accept-edits",
            Self::Auto => "auto",
        }
    }
}

/// The levels every adjustable model has. agy doesn't start with one its model lacks.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Effort {
    Low,
    Medium,
    High,
}

impl Effort {
    pub fn flag(self) -> &'static str {
        match self {
            Self::Low => "low",
            Self::Medium => "medium",
            Self::High => "high",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Theme {
    System,
    Light,
    Dark,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum AccountOrder {
    Manual,
    Quota,
    Recent,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum AccountLayout {
    Detailed,
    Compact,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ResetDisplay {
    Always,
    Hover,
    Hidden,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ProjectOrder {
    Manual,
    Recent,
    Name,
}

/// A project taken off the list, with what is needed to put it back.
#[derive(Debug, Serialize, Deserialize)]
pub struct RemovedProject {
    pub index: usize,
    pub project: Project,
}

impl Data {
    /// What is written next to the icon in the menu bar: how much the chosen account can
    /// still use, or that it needs the user.
    pub fn menu_bar(&self) -> Option<String> {
        let wanted = self.settings.menu_bar.as_deref()?;
        let account = if wanted == "recent" {
            let usable = self.accounts.iter().filter(|a| !a.paused);
            usable.max_by_key(|a| a.last_used_at)?
        } else {
            self.accounts.iter().find(|a| a.id == wanted)?
        };
        if account.problem.as_ref().is_some_and(|p| !p.is_offline()) {
            return Some("!".into());
        }
        if account.paused {
            return Some("–".into());
        }
        let quota = account
            .quota
            .as_ref()?
            .without(&self.settings.hidden_models);
        // Rounded down, like everywhere.
        Some(quota.lowest().map_or_else(
            || "–".into(),
            |left| format!("{:.0}%", (left * 100.0).floor()),
        ))
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Settings {
    pub language: Option<String>,
    pub terminal: Option<String>,
    pub agy_path: Option<String>,
    pub app_path: Option<String>,
    pub close_to_tray: bool,
    /// The small window that stays in front of the others.
    pub mini_window: bool,
    /// Sections on Overview in display order, each with its visibility. Empty uses the defaults.
    pub home_layout: Vec<(String, bool)>,
    /// How the window lists accounts and projects. The order the user made by
    /// hand is kept whatever is chosen here.
    pub account_order: AccountOrder,
    /// Detailed or compact rows on the Accounts page, stored separately from `home_layout`.
    pub account_layout: AccountLayout,
    /// When reset countdown labels appear beside quota bars.
    pub reset_display: ResetDisplay,
    pub project_order: ProjectOrder,
    /// What to do when a project's account is used up.
    pub switch_mode: Mode,
    /// The accounts that may take over from each other.
    pub switch_accounts: Vec<String>,
    pub theme: Theme,
    /// Size of the interface in percent.
    pub zoom: u32,
    /// Names of the groups of models whose quota isn't shown or acted on.
    pub hidden_models: Vec<String>,
    /// Look for a new version of this app and for new prices once a day.
    pub check_updates: bool,
    /// The usage page also counts conversations outside of this app.
    pub usage_everywhere: bool,
    /// Prices are shown in Chinese yuan instead of US dollars.
    pub yuan: bool,
    /// A version the user doesn't want to hear about again.
    pub skipped_version: Option<String>,
    /// The same for agy, such as "1.6". It has a new version almost every day.
    pub skipped_agy: Option<String>,
    /// Shows or hides the window from anywhere, such as "Control+Alt+KeyG".
    pub hotkey: Option<String>,
    /// The steps for new users were closed or finished.
    pub guide_done: bool,
    /// Leave out addresses and user names, for screenshots.
    pub hide_private: bool,
    /// The account whose quota is written next to the icon in the menu bar of macOS:
    /// its id, "recent" for the one used last, or nothing.
    pub menu_bar: Option<String>,
    /// Notify when quota runs low and when it is back.
    pub quota_alerts: bool,
    /// What is left, in percent, when a notification comes: first and last. Zero turns
    /// one of them off.
    pub alert_levels: [u8; 2],
    /// Notify once when confirmed AI credits fall at or below `credits_alert_threshold`.
    pub credits_alerts: bool,
    /// AI credits threshold for the independent low-credits notification.
    pub credits_alert_threshold: u32,
    /// Notify when an account needs the user, such as after it was signed out.
    pub account_alerts: bool,
    /// Notify when agy finishes a task or waits for an answer.
    pub task_alerts: bool,
    /// The computer doesn't fall asleep by itself while agy works on a task.
    pub stay_awake: bool,
    /// Minutes between quota checks. Zero turns them off.
    pub refresh_minutes: u64,
}

impl Settings {
    /// From the first to the last, as parts of the whole.
    pub fn levels(&self) -> [f64; 2] {
        let [a, b] = self
            .alert_levels
            .map(|level| f64::from(level.min(90)) / 100.0);
        [a.max(b), a.min(b)]
    }
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            language: None,
            terminal: None,
            agy_path: None,
            app_path: None,
            close_to_tray: true,
            mini_window: false,
            home_layout: Vec::new(),
            refresh_minutes: 15,
            menu_bar: None,
            usage_everywhere: false,
            yuan: false,
            quota_alerts: true,
            alert_levels: [25, 10],
            credits_alerts: false,
            credits_alert_threshold: 100,
            account_alerts: true,
            task_alerts: false,
            stay_awake: false,
            hide_private: false,
            guide_done: false,
            hotkey: None,
            check_updates: true,
            skipped_version: None,
            skipped_agy: None,
            zoom: 100,
            theme: Theme::System,
            hidden_models: Vec::new(),
            account_order: AccountOrder::Manual,
            account_layout: AccountLayout::Detailed,
            reset_display: ResetDisplay::Always,
            project_order: ProjectOrder::Manual,
            switch_mode: Mode::Off,
            switch_accounts: Vec::new(),
        }
    }
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct Data {
    pub version: u32,
    pub accounts: Vec<Account>,
    pub projects: Vec<Project>,
    pub settings: Settings,
    /// The latest first.
    pub switches: Vec<Switch>,
    /// Conversations that are listed first, the latest pinned one first. One keeps its id
    /// when it goes on with another account.
    pub pinned_talks: Vec<String>,
    /// Conversations that aren't listed until they go on.
    pub away: Vec<Away>,
    /// The tags of conversations, by id. One without tags isn't in it.
    pub talk_tags: BTreeMap<String, Vec<String>>,
    /// First messages the user saved.
    pub messages: Vec<Message>,
}

/// A project that went on with another account.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Switch {
    pub at: u64,
    pub project: String,
    /// The names, because the accounts can be renamed or removed.
    pub from: String,
    pub to: String,
    /// What the old account had left, from 0 to 1.
    pub left: Option<f64>,
    /// Without asking the user.
    pub auto: bool,
    /// The conversation went along.
    pub conversation: bool,
}

/// What happened to damaged data.
#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Recovery {
    /// The version before it was used.
    Restored,
    /// There was no usable version, so the lists are empty. The account folders
    /// are still there.
    Lost,
}

#[derive(Debug, Clone, Serialize)]
pub struct AgyInfo {
    pub path: String,
    pub version: String,
    /// Why this agy can't be used, if it can't.
    pub problem: Option<Problem>,
    /// Shows when the file was replaced, for example by an update.
    #[serde(skip)]
    pub stamp: Option<(u64, SystemTime)>,
}

#[derive(Debug, Clone, Serialize)]
pub struct Terminal {
    pub id: &'static str,
    pub label: &'static str,
}

/// Everything the interface renders, sent as a whole after each change.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Snapshot {
    pub accounts: Vec<Account>,
    pub projects: Vec<Project>,
    pub settings: Settings,
    pub switches: Vec<Switch>,
    pub pinned_talks: Vec<String>,
    pub away: Vec<Away>,
    pub talk_tags: BTreeMap<String, Vec<String>>,
    pub messages: Vec<Message>,
    pub agy: Option<AgyInfo>,
    /// Where the Antigravity desktop app is installed.
    pub app: Option<String>,
    pub terminals: Vec<Terminal>,
    pub refreshing: Vec<String>,
    pub recovery: Option<Recovery>,
    /// This agy can also be used in the browser.
    pub has_browser: bool,
    /// A version of agy that is newer than the installed one.
    pub newer_agy: Option<String>,
    /// Projects whose folder isn't there at the moment.
    pub missing: Vec<String>,
    /// Projects that don't use the account of the folder they are in, with that
    /// account.
    pub expected: HashMap<String, String>,
    /// Projects with a conversation to go on with.
    pub resumable: Vec<String>,
    /// A problem from outside the window, such as the tray menu.
    pub unexplained: Option<Problem>,
    /// The account each project could move to, by project.
    pub suggestions: HashMap<String, String>,
    /// Still looking for agy.
    pub detecting: bool,
    /// agy is being installed or updated.
    pub installing: bool,
    /// For accounts whose desktop app was opened from here.
    pub app_accounts: HashMap<String, AppAccount>,
    /// Accounts whose desktop app is open.
    pub running: Vec<String>,
    /// Those that wait for the user first, and those that ended last.
    pub tasks: Vec<Task>,
    /// Conversations that were open in terminals when the computer or this app ended.
    pub again: Vec<Again>,
    /// Why the computer can't be kept from falling asleep.
    pub awake: Option<Problem>,
}

/// What is known about the account an open app is signed in to.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase", tag = "kind")]
pub enum AppAccount {
    Checking,
    Match,
    /// Signed in to another Google account than expected.
    Different {
        email: String,
    },
    /// The app didn't say which account it uses.
    Unknown,
    /// The app failed soon after it was opened.
    Stopped,
}

impl AppAccount {
    /// For reports, which must not contain the address.
    pub fn code(&self) -> &'static str {
        match self {
            Self::Checking => "checking",
            Self::Match => "match",
            Self::Different { .. } => "different account",
            Self::Unknown => "unknown account",
            Self::Stopped => "stopped",
        }
    }
}
