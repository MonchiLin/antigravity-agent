import { invoke } from "@tauri-apps/api/core";
import type { Prices, Quote } from "./prices";

export type Problem = { code: string; detail: string | null };

/** What the notification that was clicked is about. */
export type Goal =
  | { kind: "task"; accountId: string; id: string }
  | { kind: "account" | "project"; id: string };

export type Bucket = {
  id: string;
  name: string;
  window: string;
  remaining: number;
  resetsAt: string | null;
  /** When it is used up at the recent pace, if that is before the reset. In seconds. */
  runsOut: number | null;
  /** Which part of the whole is used in a day at the recent pace, if that is known. */
  pace: number | null;
  /** The last check before Google gave back a weekly quota early. In seconds. */
  refilled: number | null;
};

export type Quota = {
  groups: { name: string; buckets: Bucket[] }[];
  updatedAt: number;
};

export type CreditsState =
  | { kind: "available"; amount: number; checkedAt: number }
  | { kind: "unsupported"; checkedAt: number }
  | { kind: "unreadable"; checkedAt: number };

export type Account = {
  id: string;
  name: string;
  email: string | null;
  note: string;
  /** To find several accounts at once. */
  tags: string[];
  color: number;
  shareDevConfig: boolean;
  shareSsh: boolean;
  shareSkills: boolean;
  sharePlugins: boolean;
  sharedMcp: string[];
  /** Empty when the user's own Git identity is used. */
  gitName: string;
  gitEmail: string;
  sshKey: string | null;
  /** Everything of this account goes through it; empty for the computer's own setting. */
  proxy: string;
  /** Projects added from inside these folders use this account. */
  folders: string[];
  lastUsedAt: number | null;
  /** Set aside: keeps everything, but does nothing by itself and can't be opened. */
  paused: boolean;
  plan: { id: string; name: string } | null;
  /** What the user pays for the plan in a month, in US dollars or Chinese yuan. */
  price: { amount: number; yuan: boolean } | null;
  /** AI credits left, for accounts that have any. */
  credits: number | null;
  creditsState: CreditsState | null;
  quota: Quota | null;
  problem: Problem | null;
};

export type AccountEdit = Pick<
  Account,
  "name" | "color" | "note" | "tags" | "shareDevConfig" | "shareSsh" | "shareSkills" | "sharePlugins" | "sharedMcp" | "gitName" | "gitEmail" | "sshKey" | "proxy" | "folders" | "price"
>;

/** One thing the health check looked at. */
export type Finding = { id: string; state: "good" | "notice" | "bad"; detail: string | null };

/** A project that went on with another account. */
export type Switch = {
  at: number;
  project: string;
  from: string;
  to: string;
  /** What the old account had left, from 0 to 1. */
  left: number | null;
  /** Without asking. */
  auto: boolean;
  /** The conversation went along. */
  conversation: boolean;
};

/** One of the user's own MCP servers. Its values never reach the interface. */
export type McpServer = {
  name: string;
  remote: boolean;
  mayHaveSecrets: boolean;
  taken: boolean;
};

export type Effect = "allow" | "ask" | "deny";
/** Such as "command(git status)". */
export type PermissionRule = {
  effect: Effect;
  /** As agy has it. */
  rule: string;
  /** As the user would write it. */
  shown: string;
  /** On Windows some rules only count without anything after them, or only look at the start of the line. */
  flaw: "exact" | "start" | null;
  /** What to add instead, if it stops less or allows more than it should. */
  instead: string | null;
};

/** How agy starts in a project. */
export type ProjectStart = Pick<
  Project,
  "model" | "mode" | "effort" | "remoteControl" | "compactAt" | "agent" | "sandbox" | "moreFolders" | "args"
>;

export type Project = {
  id: string;
  name: string;
  path: string;
  accountId: string | null;
  lastOpenedAt: number | null;
  pinned: boolean;
  /** To find several projects at once. */
  tags: string[];
  /** What agy starts with in this project, or null for its own default. */
  model: Model | null;
  mode: PermissionMode | null;
  /** Only without a chosen model, whose name says it already. */
  effort: Effort | null;
  /** The conversation can go on in a browser with the same Google account. */
  remoteControl: boolean;
  /** How full the context may be, in percent, before agy sums up the conversation. */
  compactAt: number | null;
  /** The custom agent new conversations begin with. */
  agent: string | null;
  /** agy runs its commands in its own sandbox. */
  sandbox: boolean;
  /** Folders agy may work in besides the project's. */
  moreFolders: string[];
  /** More arguments for agy, as typed. */
  args: string;
};

export type Editor = { id: string; label: string };
export type Model = { id: string; name: string };
export type Effort = "low" | "medium" | "high";
export type PermissionMode = "plan" | "accept-edits" | "auto";

/** Passed back unchanged to undo a removal. */
export type RemovedProject = { index: number; project: Project };

export type Settings = {
  language: string | null;
  terminal: string | null;
  agyPath: string | null;
  appPath: string | null;
  closeToTray: boolean;
  /** The small window that stays in front of the others. */
  miniWindow: boolean;
  refreshMinutes: number;
  /** On a Mac, the account whose quota is in the menu bar, "recent" for the one used last. */
  menuBar: string | null;
  /** The usage page also counts conversations outside of this app. */
  usageEverywhere: boolean;
  /** Prices are in Chinese yuan instead of US dollars. */
  yuan: boolean;
  quotaAlerts: boolean;
  /** What is left in percent when a notification comes, first and last. Zero is off. */
  alertLevels: [number, number];
  /** Notify once when confirmed AI credits fall at or below the configured threshold. */
  creditsAlerts: boolean;
  creditsAlertThreshold: number;
  /** When an account needs the user, such as after it was signed out. */
  accountAlerts: boolean;
  /** Notify when agy finishes a task or waits for an answer. */
  taskAlerts: boolean;
  /** The computer doesn't fall asleep by itself while agy works on a task. */
  stayAwake: boolean;
  hidePrivate: boolean;
  guideDone: boolean;
  /** Shows or hides the window from anywhere, such as "Control+Alt+KeyG". */
  hotkey: string | null;
  checkUpdates: boolean;
  skippedVersion: string | null;
  /** The same for agy, such as "1.6". */
  skippedAgy: string | null;
  theme: "system" | "light" | "dark";
  /** Size of the interface in percent. */
  zoom: number;
  /** Names of the groups of models whose quota isn't shown. */
  hiddenModels: string[];
  accountOrder: "manual" | "quota" | "recent";
  accountLayout: "detailed" | "compact";
  resetDisplay: "always" | "hover" | "hidden";
  homeLayout: [string, boolean][];
  projectOrder: "manual" | "recent" | "name";
  /** What to do when a project's account is used up. */
  switchMode: "off" | "ask" | "auto";
  switchAccounts: string[];
};

/** What a quota check said about each limit. */
export type QuotaPoint = {
  /** In seconds since 1970. */
  at: number;
  limits: Record<string, { left: number; resets: number | null }>;
};

/** Whether the folder is on another computer. */
export const onSsh = (path: string) => path.startsWith("ssh://");
/** Whether the folder is on another computer or in WSL, where agy runs there. */
export const isRemote = (path: string) => onSsh(path) || /^(\\\\\?\\UNC\\|\\\\)wsl(\$|\.localhost)\\/i.test(path);

/** What one account used of one model in a quarter of an hour. */
export type Used = {
  accountId: string;
  conversationId: string;
  /** By a helper that the conversation started. */
  helper: boolean;
  /** Where it took place. Conversations of the desktop app often have none. */
  folder: string | null;
  /** Empty when the transcript doesn't say. */
  model: string;
  /** When the quarter began, in seconds since 1970. */
  at: number;
  /** Without the cached part. */
  input: number;
  cached: number;
  /** Tokens written to cache, when recorded by agy. */
  cacheWrite?: number | null;
  output: number;
  /** Billing tier used for pricing. */
  tier: string;
  /** API-equivalent cost, cache read savings, effective dates, and missing items. */
  quote: Quote;
  /** The answers agy saved the times of. The numbers below are only about them. */
  timed: number;
  /** Until the first token came, all together, in milliseconds. */
  waited: number;
  /** Until the answers were complete, all together, in milliseconds. */
  took: number;
  timedOutput: number;
};

/** A conversation that contains what was searched for. */
/** A Git worktree of a project. */
export type Copy = {
  path: string;
  branch: string | null;
  /** Files that aren't committed. None when git couldn't tell. */
  open: number | null;
  /** Commits that only this branch has. */
  ahead: number | null;
  /** Submodules with commits or stashes that are nowhere else. They go with the copy, even if
   * its branch stays. None when git couldn't tell. */
  submodules: string[] | null;
  /** The branch wasn't made for the copy, so it stays when the copy is removed. */
  keeps: boolean;
};

/** The folder of a conversation is gone. If it was in a copy, that can be made again: with its
 * branch, with a new one from there because it is open somewhere else, or with a new one from
 * the project's commit. */
export type Lost = { again: { branch: string; begins: "old" | "beside" | "new" } | null };

/** A branch that a copy can be made of. */
export type Branch = {
  id: string;
  name: string;
  /** The server it is on, if it isn't here yet. */
  remote: string | null;
};

export type Commit = {
  id: string;
  author: string;
  /** In seconds since 1970. */
  at: number;
  subject: string;
  files: number;
  added: number;
  removed: number;
};

export type Place = "terminal" | "app";

/** A conversation of one of the accounts. */
export type Talk = {
  accountId: string;
  id: string;
  place: Place;
  title: string;
  /** The desktop app doesn't always work in a folder. */
  folder: string | null;
  /** Such as "2026-12-22 18:30:52+00:00". */
  changed: string;
  state: "idle" | "working" | "waiting";
  /** Tokens the model has in mind, out of what it can. */
  context: { used: number; limit: number } | null;
  /** The user archived it in the desktop app or on agy's web page. Only there it can be
   * restored. */
  archived: boolean;
};
export type Tool = {
  name: string;
  about: string;
  /** Why it didn't work. Empty when agy doesn't say why. */
  failed: string | null;
  /** The user stopped it or didn't allow it. */
  stopped: boolean;
  /** The parts of a file it replaced. */
  /** The file it wrote, unless that is one of agy's own. */
  file: string | null;
  changes: { before: string; after: string }[];
};
export type Block =
  /** With what agy used until the next message of the user. */
  | { kind: "user"; at: string; text: string; used: TalkTokens[] }
  | { kind: "agent" | "error"; at: string; text: string }
  | { kind: "tools"; at: string; tools: Tool[] };
/** `also` is another file with rules in the same folder. */
export type Rules = { name: string; text: string; also: string | null };
/** A changed file with its changed parts as git writes them, which are empty for a binary
 * or a very long file. */
export type ChangedFile = { path: string; added: number; removed: number; text: string };
/** `more` files aren't in the list because there are too many. */
export type Changes = { files: ChangedFile[]; more: number };
/** Something agy works on or has worked on since this app was started. */
export type Task = {
  accountId: string;
  /** Of the conversation. */
  id: string;
  place: Place;
  title: string;
  folder: string | null;
  /** Idle once it has ended. */
  state: Talk["state"];
  /** When the user asked for it, in seconds since 1970. */
  since: number;
  /** When it ended or began to wait. */
  changed: number | null;
  /** What agy does right now, or wants to do and asks about. */
  doing: Tool | null;
  canceled: boolean;
  /** Why agy gave up, in its own words. Empty when it doesn't say. */
  failed: string | null;
  /** It has ended, but its terminal is still open. */
  open: boolean;
};
export type TalkTokens = {
  model: string;
  input: number;
  cached: number;
  cacheWrite?: number | null;
  output: number;
  quote: Quote;
};
export type TalkContent = {
  blocks: Block[];
  /** The files agy wrote, and how often. */
  files: [string, number][];
  tokens: TalkTokens[];
  /** It started subagents. Their tokens are in conversations of their own. */
  helpers: boolean;
  /** It is a fork and has answers of the original, whose tokens count there. */
  forked: boolean;
  /** What the context is made of, the largest first, in agy's own words. */
  parts: { name: string; tokens: number; largest: [string, number][] }[];
  /** Files with rules that agy left out, because all together were too long. */
  leftOut: string[];
};

export type Found = {
  accountId: string;
  conversationId: string;
  place: Place;
  title: string;
  folder: string | null;
  changed: string;
  /** Text before the match, the match, and after it. */
  snippet: [string, string, string] | null;
};

/** A skill, plugin or MCP server an account has. */
export type Extra = {
  name: string;
  on: boolean;
  /** Comes from the user's own Antigravity. */
  shared: boolean;
};
/** An MCP server as the user describes it. Arguments and values have a line each. */
/** An MCP server without its keys. None for what may hold one. */
export type KnownServer = { remote: boolean; target: string | null; args: string | null; names: string[] };
/** What a plugin runs by itself. */
export type PluginCommands = {
  runs: { kind: "hook" | "server" | "sidecar"; when: string; command: string }[];
  /** Files that couldn't be understood. */
  unclear: string[];
};
export type NewServer = { name: string; target: string; args: string; values: string };
/** A conversation that was open in a terminal when the computer or this app ended. */
export type Again = { accountId: string; id: string; title: string; folder: string };
export type Extras = { skills: Extra[]; plugins: Extra[]; servers: Extra[] };

/** One of an account's saved conversations in agy. */
export type Conversation = {
  id: string;
  title: string;
  size: string;
  bytes: number;
  /** Day of the last change, as "2026-12-23". */
  day: string;
  open: boolean;
  /** The bytes of the original that agy kept when it shrank this one. */
  original: number | null;
};

/** Which Google account an open desktop app turned out to use. */
export type AppAccount =
  | { kind: "checking" | "match" | "unknown" | "stopped" }
  | { kind: "different"; email: string };

export type State = {
  accounts: Account[];
  projects: Project[];
  settings: Settings;
  agy: { path: string; version: string; problem: Problem | null } | null;
  app: string | null;
  terminals: { id: string; label: string }[];
  refreshing: string[];
  /** Still looking for agy. */
  detecting: boolean;
  installing: boolean;
  /** A problem from outside the window, such as the tray menu, until it is dismissed. */
  unexplained: Problem | null;
  /** Why the computer can't be kept from falling asleep. */
  awake: Problem | null;
  /** Set when the saved data was damaged, until it is dismissed. */
  recovery: "restored" | "lost" | null;
  /** This agy can also be used in the browser. */
  hasBrowser: boolean;
  /** A version of agy that is newer than the installed one. */
  newerAgy: string | null;
  /** Projects whose folder isn't there at the moment. */
  missing: string[];
  /** The account of the folder a project is in, for projects that use another one. */
  expected: Record<string, string>;
  /** Projects with a conversation to go on with. */
  resumable: string[];
  /** The account each project could move to, by project. */
  suggestions: Record<string, string>;
  appAccounts: Record<string, AppAccount>;
  /** Accounts whose desktop app is open. */
  running: string[];
  /** Those that wait for the user first, and those that ended last. */
  tasks: Task[];
  again: Again[];
  /** The ids of conversations that are listed first. */
  pinnedTalks: string[];
  /** The tags of conversations, by id. */
  talkTags: Record<string, string[]>;
  /** Conversations that aren't listed, with the time of their last change by then. */
  away: { id: string; changed: string }[];
  /** First messages the user saved. Without a project they are for all. */
  messages: { id: string; name: string; text: string; projectId: string | null }[];
  /** The latest first. */
  switches: Switch[];
};

export const ZOOMS = [75, 90, 100, 110, 125, 150];

export const backend = {
  state: () => invoke<State>("get_state"),
  /** The proxy is for a new account, and empty for none of its own. */
  startSignIn: (accountId: string | null, name: string, proxy: string) =>
    invoke<{ sessionId: string; url: string }>("start_sign_in", { accountId, name, proxy }),
  importLocalSignIn: (name: string, proxy: string) => invoke<string>("import_local_sign_in", { name, proxy }),
  openSignInPage: () => invoke<void>("open_sign_in_page"),
  finishSignIn: (sessionId: string, code: string) =>
    invoke<string>("finish_sign_in", { sessionId, code }),
  cancelSignIn: () => invoke<void>("cancel_sign_in"),
  editAccount: (id: string, edit: AccountEdit) => invoke<void>("edit_account", { id, edit }),
  pauseAccount: (id: string, paused: boolean) => invoke<void>("pause_account", { id, paused }),
  moveAccount: (id: string, to: number) => invoke<void>("move_account", { id, to }),
  listMcpServers: (id: string) => invoke<McpServer[]>("list_mcp_servers", { id }),
  removeAccount: (id: string, keepUsage: boolean) => invoke<void>("remove_account", { id, keepUsage }),
  /** Deletes the numbers of removed accounts. */
  forgetRemoved: () => invoke<void>("forget_removed"),
  refreshAccount: (id: string) => invoke<void>("refresh_account", { id }),
  refreshAll: () => invoke<void>("refresh_all"),
  addSshProject: (host: string, folder: string) =>
    invoke<string>("add_ssh_project", { host, folder }),
  addProject: (path: string) => invoke<string>("add_project", { path }),
  /** Adds the folders among the paths and tells how many there were. */
  addProjects: (paths: string[]) => invoke<number>("add_projects", { paths }),
  assignProject: (id: string, accountId: string) =>
    invoke<void>("assign_project", { id, accountId }),
  /** An empty name goes back to the folder's. */
  editProject: (id: string, name: string, pinned: boolean) =>
    invoke<void>("edit_project", { id, name, pinned }),
  /** The rules agy follows in a project, or everywhere with an account. */
  readRules: (id: string) => invoke<Rules>("read_rules", { id }),
  /** Fails when they aren't what was `seen` any more. */
  writeRules: (id: string, name: string, seen: string, text: string) =>
    invoke<void>("write_rules", { id, name, seen, text }),
  tagProject: (id: string, tags: string[]) => invoke<void>("tag_project", { id, tags }),
  relocateProject: (id: string, path: string) => invoke<void>("relocate_project", { id, path }),
  /** Puts it in the place of `target`. */
  moveProject: (id: string, target: string) => invoke<void>("move_project", { id, target }),
  removeProject: (id: string) => invoke<RemovedProject>("remove_project", { id }),
  restoreProject: (removed: RemovedProject) => invoke<void>("restore_project", { removed }),
  /** False when the account doesn't have the model that was chosen. Another
   * account than the project's is only used this time. */
  openProject: (id: string, accountId?: string) =>
    invoke<boolean>("open_project", { id, accountId }),
  /** The same with a new conversation that begins with this message. */
  openWithMessage: (id: string, message: string) => invoke<boolean>("open_project", { id, message }),
  /** Opens the project at its last conversation. False without the chosen model. */
  resumeProject: (id: string) => invoke<boolean>("resume_project", { id }),
  /** Starts agy's web page for the project in a terminal, which shows its address. */
  openInBrowser: (id: string) => invoke<boolean>("open_in_browser", { id }),
  showWindow: () => invoke<void>("show_window"),
  fitMini: (height: number) => invoke<void>("fit_mini", { height }),
  fitPanel: (height: number) => invoke<void>("fit_panel", { height }),
  closePanel: () => invoke<void>("close_panel"),
  quotaHistory: (accountId: string) => invoke<QuotaPoint[]>("quota_history", { accountId }),
  saveTable: (path: string, text: string) => invoke<void>("save_table", { path, text }),
  savePicture: (path: string, png: Uint8Array) => invoke<void>("save_picture", { path, png: [...png] }),
  /** None without a repository. */
  listCommits: (id: string) => invoke<Commit[] | null>("list_commits", { id }),
  /** What a commit changed, or without one what isn't committed yet. */
  listChanges: (id: string, commit: string | null) => invoke<Changes | null>("list_changes", { id, commit }),
  /** None without a repository. */
  listCopies: (id: string) => invoke<Copy[] | null>("list_copies", { id }),
  /** Gives back the folder of the project in the new copy, and files that couldn't be copied along. */
  makeCopy: (id: string, name: string) => invoke<{ path: string; missed: string[] }>("make_copy", { id, name }),
  /** The same for a branch that is there already. */
  makeCopyOf: (id: string, branch: string) =>
    invoke<{ path: string; missed: string[] }>("make_copy_of", { id, branch }),
  /** Whether the folder of a conversation in the terminal is gone, and if it was in a copy,
   * how that can be made again. */
  lostFolder: (accountId: string, id: string, folder: string) =>
    invoke<Lost | null>("lost_folder", { accountId, id, folder }),
  makeCopyAgain: (accountId: string, id: string, folder: string) =>
    invoke<{ path: string; missed: string[] }>("make_copy_again", { accountId, id, folder }),
  /** Those with the latest commits first. */
  listBranches: (id: string) => invoke<{ list: Branch[]; more: boolean }>("list_branches", { id }),
  openCopy: (id: string, path: string, message?: string) =>
    invoke<boolean>("open_copy", { id, path, message: message ?? null }),
  /** Everything that is different in a copy since it was made. None when git couldn't tell. */
  copyChanges: (id: string, path: string) => invoke<Changes | null>("copy_changes", { id, path }),
  showCopy: (id: string, path: string) => invoke<void>("show_copy", { id, path }),
  /** Without `force` only when no work would be lost. */
  removeCopy: (id: string, path: string, force: boolean) => invoke<void>("remove_copy", { id, path, force }),
  listPrices: () => invoke<Prices>("list_prices"),
  tokenUsage: () => invoke<Used[]>("token_usage"),
  /** A new search from the same place ends the one before, which then has only a part. */
  searchConversations: (text: string, place: "page" | "palette") =>
    invoke<Found[]>("search_conversations", { text, place }),
  /** Adds one, or changes the one with this id. Gives back its id. */
  saveMessage: (id: string | null, name: string, text: string, projectId: string | null) =>
    invoke<string>("save_message", { id, name, text, projectId }),
  removeMessage: (id: string) => invoke<void>("remove_message", { id }),
  tagTalk: (id: string, tags: string[]) => invoke<void>("tag_talk", { id, tags }),
  putAway: (talks: { id: string; changed: string }[], away: boolean) => invoke<void>("put_away", { talks, away }),
  pinTalk: (id: string, pinned: boolean) => invoke<void>("pin_talk", { id, pinned }),
  dismissAgain: () => invoke<void>("dismiss_again"),
  showTerminal: (accountId: string, id: string) =>
    invoke<void>("show_terminal", { accountId, id }),
  checkAccount: (id: string) => invoke<Finding[]>("check_account", { id }),
  listTalks: () => invoke<Talk[]>("list_talks"),
  readTalk: ({ accountId, place, id }: Talk) =>
    invoke<TalkContent>("read_talk", { accountId, place, id }),
  /** Opens a file the conversation changed, or shows where it is without an editor. */
  openChangedFile: ({ accountId, place, id }: Talk, path: string, editor: string | null) =>
    invoke<void>("open_changed_file", { accountId, place, id, path, editor }),
  exportTalk: ({ accountId, place, id, title }: Talk, path: string) =>
    invoke<void>("export_talk", { accountId, place, id, title, path }),
  /** Goes on with a conversation from the terminal, as the account that has it. */
  resumeFound: (accountId: string, conversationId: string, folder: string) =>
    invoke<boolean>("resume_found", { accountId, conversationId, folder }),
  /** A new terminal in which the user can import a conversation of the desktop app. */
  openForImport: (accountId: string, folder: string) =>
    invoke<boolean>("open_for_import", { accountId, folder }),
  listPermissions: (id: string) => invoke<PermissionRule[]>("list_permissions", { id }),
  addPermission: (id: string, effect: Effect, rule: string) => invoke<void>("add_permission", { id, effect, rule }),
  removePermission: (id: string, effect: Effect, rule: string) =>
    invoke<void>("remove_permission", { id, effect, rule }),
  setProjectStart: (id: string, start: ProjectStart) => invoke<void>("set_project_start", { id, start }),
  /** The custom agents of a project and its account. */
  listAgents: (id: string) => invoke<{ name: string; about: string }[]>("list_agents", { id }),
  listModels: (accountId: string) => invoke<Model[]>("list_models", { accountId }),
  switchProject: (id: string) => invoke<void>("switch_project", { id }),
  openApp: (accountId: string) => invoke<void>("open_app", { accountId }),
  /** The code editors on this computer. */
  listEditors: () => invoke<Editor[]>("list_editors"),
  openInEditor: (id: string, editor: string) => invoke<void>("open_in_editor", { id, editor }),
  copyText: (text: string) => invoke<void>("copy_text", { text }),
  /** Too large to be sent as text. */
  copyPicture: ({ data, width }: ImageData) =>
    invoke<void>("copy_picture", new Uint8Array(data.buffer), { headers: { width: String(width) } }),
  /** Takes the ID of a project or an account. */
  /** In bytes. */
  copySize: (id: string, path: string) => invoke<number>("copy_size", { id, path }),
  /** A terminal without agy, in the folder of the project or of a copy. */
  openShell: (id: string, copy?: string) => invoke<void>("open_shell", { id, copy: copy ?? null }),
  openFolder: (id: string) => invoke<void>("open_folder", { id }),
  createShortcut: (accountId: string) => invoke<void>("create_shortcut", { accountId }),
  openAppLogs: (accountId: string) => invoke<void>("open_app_logs", { accountId }),
  closeApp: (accountId: string) => invoke<void>("close_app", { accountId }),
  saveSettings: (settings: Settings) => invoke<void>("save_settings", { settings }),
  startsAtLogin: () => invoke<boolean>("starts_at_login"),
  startAtLogin: (on: boolean) => invoke<void>("start_at_login", { on }),
  explained: () => invoke<void>("explained"),
  takeGoal: () => invoke<Goal | null>("take_goal"),
  keepWindow: (keep: boolean) => invoke<void>("keep_window", { keep }),
  listExtras: (id: string) => invoke<Extras>("list_extras", { id }),
  turnExtra: (id: string, kind: "plugin" | "mcp", name: string, on: boolean) =>
    invoke<void>("turn_extra", { id, kind, name, on }),
  /** From a folder or a Git address. */
  /** Gives back those that stay off until the user has seen what they run. */
  installPlugin: (id: string, source: string) => invoke<string[]>("install_plugin", { id, source }),
  pluginCommands: (id: string, name: string) => invoke<PluginCommands>("plugin_commands", { id, name }),
  removePlugin: (id: string, name: string) => invoke<void>("remove_plugin", { id, name }),
  addMcpServer: (id: string, server: NewServer) => invoke<void>("add_mcp_server", { id, server }),
  knownMcpServer: (id: string, name: string) => invoke<KnownServer>("known_mcp_server", { id, name }),
  /** What wasn't known and is still empty stays, and so does a name alone on its line. */
  changeMcpServer: (id: string, server: NewServer) => invoke<void>("change_mcp_server", { id, server }),
  removeMcpServer: (id: string, name: string) => invoke<void>("remove_mcp_server", { id, name }),
  listConversations: (id: string) => invoke<Conversation[]>("list_conversations", { id }),
  deleteConversations: (id: string, ids: string[]) =>
    invoke<void>("delete_conversations", { id, ids }),
  /** agy keeps the originals. */
  shrinkConversations: (id: string, ids: string[]) =>
    invoke<{ count: number; freed: number }>("shrink_conversations", { id, ids }),
  unshrinkConversation: (id: string, conversation: string) =>
    invoke<void>("unshrink_conversation", { id, conversation }),
  /** Transcripts of conversations that were deleted without them. */
  countLeftovers: (id: string) => invoke<{ count: number; bytes: number }>("count_leftovers", { id }),
  deleteLeftovers: (id: string) => invoke<void>("delete_leftovers", { id }),
  deleteOriginals: (id: string) => invoke<void>("delete_originals", { id }),
  /** Facts for a bug report, without anything private. */
  report: () => invoke<string>("report"),
  detectAgy: () => invoke<void>("detect_agy"),
  /** Installs agy, or updates it when it is already there. */
  installAgy: () => invoke<void>("install_agy"),
  /** Google's page for verifying an account or appealing; without an ID, for the sign-in that just failed. */
  openHelpLink: (accountId: string | null) => invoke<void>("open_help_link", { accountId }),
  /** Whether there was a link to copy. There is none when the problem was solved meanwhile. */
  copyHelpLink: (accountId: string | null) => invoke<boolean>("copy_help_link", { accountId }),
  saveBackup: (path: string) => invoke<void>("save_backup", { path }),
  restoreBackup: (path: string) =>
    invoke<{ accounts: number; projects: number }>("restore_backup", { path }),
  openReleaseNotes: (version: string) => invoke<void>("open_release_notes", { version }),
  openDataFolder: () => invoke<void>("open_data_folder"),
  dismissRecovery: () => invoke<void>("dismiss_recovery"),
  openDownloadPage: () => invoke<void>("open_download_page"),
};

export function toProblem(error: unknown): Problem {
  if (typeof error === "object" && error !== null && "code" in error) return error as Problem;
  return { code: "unknown", detail: error instanceof Error ? error.message : String(error) };
}
