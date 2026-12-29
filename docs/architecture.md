# Architecture

English | [简体中文](architecture.zh-CN.md)

The desktop app has a Tauri (Rust) backend and a React interface. The backend stores accounts and projects and starts the official clients. The interface only shows the state and sends actions.

## Where data is stored

Everything is in the system's local app data folder, on Windows `%LOCALAPPDATA%\com.antigravity-agent.app`:

```
state.json                    accounts, projects, settings and the last quota, without sign-ins
state.backup.json             the previous version, used if state.json is damaged
accounts/<account id>/        the user folder of that account
  .gemini/antigravity-cli/    agy's sign-in, settings and conversations
  .gemini/                    the desktop app's sign-in, settings and conversations
  antigravity-app/            the desktop app's window data
```

## Account isolation

### Separate home folders

When `agy` or the desktop app is started, `HOME` and `USERPROFILE` point to the account's folder, and `AGY_CLI_FORCE_FILE_TOKEN_STORAGE=true` is set. With this switch, the sign-in is stored in the account's folder instead of the system credentials that all accounts would share. Environment variables that change the sign-in, the project or the service address are cleared first. They are listed in `UNSET` in `agy.rs`.

The desktop app also gets `--user-data-dir`. It allows one instance per folder, so opening the same account again only brings up its window.

### Checking the switch

Before the desktop app is opened, its `language_server` is checked for support of the switch. Without support it isn't opened, so that it can't use the system's sign-in by mistake. `agy` is checked in the same way: without support there is no sign-in, no quota check and no opening of projects. File size and modification time are compared before each use, so `agy` is checked again after an update.

The switch isn't documented officially. GitHub therefore tests it every day with the latest `agy` (`.github/scripts/check-isolation.mjs`): it puts a fake sign-in into the system credentials and confirms that `agy` in an account's folder can't read it. If that fails, an issue is opened automatically.

### Checking who is signed in

A supported switch doesn't prove that the sign-in is right, so the account is checked after the desktop app opens (`hub.rs`). The app writes the address of its local service into the account's own folder. That service is asked for the email address that is signed in. If it differs, the user is warned. If there is no answer, "Account not confirmed" is shown. The answer contains no credentials. If the app exits unexpectedly within a minute, the user is pointed to the logs.

`agy`'s sign-in can change too: the user can sign out in a terminal and sign in to another Google account, and `agy usage` doesn't say whose quota it shows. The address is therefore checked with `agy login --status` before and after each quota check, before opening a project and before switching accounts (`check_sign_in` in `accounts.rs`). If the size and modification time of the sign-in file haven't changed, the last answer is used without running `agy`. If the address differs, the account keeps its own quota and history, but it isn't used for projects, the desktop app or switching until the user signs in again. If the question can't be answered, for example offline, the last answer counts. Opening a project waits at most 5 seconds for this.

### The desktop app's program files

All accounts share one Antigravity program, so only the user's usual app installs updates. Before an account is opened, automatic update checks are turned off in its window data (`autoCheckForUpdates`), unless its window is already open. If the user turns them on again in a separate window, they are turned off the next time it is opened.

After an Antigravity update, old caches can leave the window blank. When the program files have changed, the web and GPU caches of an account are cleared the first time it is opened. They are listed in `CACHES` in `desktop.rs`. Sign-ins, settings, conversations and cookies aren't among them.

Whether an account's window is open is read from the lock file in its data folder every 3 seconds, so it is still known after this app restarts. Windows are closed with a normal quit, never by force.

### What accounts share with the user's own setup

- **Tools**: with another user folder, tools such as Git don't find their settings. `share_dev_config` uses environment variables to point Git, npm, Cargo, Rustup, Go and Gradle to the real locations. `share_ssh` creates a link to `~/.ssh` in the account's folder.
- **Git identity**: an account can have its own Git name, email address and SSH key (`git.rs`). Before it is opened, `account.gitconfig` is written to its folder. That file includes the user's own Git settings first and then overrides these values, and `GIT_CONFIG_GLOBAL` points to it. If the chosen key doesn't exist, the account isn't opened, so that nothing is pushed with another key.
- **Skills and plugins** use Antigravity's own `skills.json` and `plugins.json` (`share.rs`), which list the user's original folders. Nothing is copied or linked. Removing an account doesn't affect the originals, and things the user adds later show up by themselves.
- **MCP** has no such list, so the chosen servers are copied to the account's own `mcp_config.json`, including their keys, because they don't work without them. A server of the same name that the account already has isn't replaced. The copies are updated before each opening, so changed keys are picked up. The interface only gets the names and types of servers, never their content. Servers added in the interface are also written to this file directly. `agy mcp add` isn't used, because other programs can read keys from its command line.
- **Appearance**: the first time an account opens the desktop app, it takes over the user's theme, font size and contrast where the account has no value of its own. `share.rs` lists each setting that may be taken over. Automatic execution, the sandbox, file access and permissions aren't among them. Each account decides about those itself.

## Signing in

- **Sign in with Google** (`signin.rs`): runs `agy login --no-browser`, gives the link to the user and passes the authorization code back to `agy`. A link only works once. After a failure, the user has to start again.
- **Use this computer's sign-in** (`local.rs`): finds the current sign-in in the same order as `agy`, writes it unchanged to the account's folder, and keeps this computer's `installation_id`.
- **Desktop app** (`desktop.rs`): its sign-in has the same format as `agy`'s but another file name. It is copied when the app is first opened, and the app looks after it from then on. Signing in again here deletes that copy, and the next opening makes a new one.

The folder of a new account has a `.pending-sign-in` marker until the sign-in is confirmed. Folders with the marker are deleted after a failure, a cancellation or the next start. An account can get its own proxy while it is added, which is used from the first run of `agy`. A proxy can contain a password, so it is only kept in memory until the account is complete (`Store::new_proxies`).

`classify` in `agy.rs` sorts `agy`'s errors. Email addresses, link parameters and anything that looks like a credential are removed from the details users see, because users paste them into issues.

## Quota

### Checking

Quota is read with `agy usage --json` in the account's folder. While quota, plan, AI credits and the list of models are read, `agy` can't start other programs (`alone.rs`). Otherwise it would start the account's MCP servers each time ([how and why](notes/implemented/2026-12-25-checks-without-mcp.md), in Chinese).

Accounts are checked one after another: every 15 minutes by default while they are in use, and every 4 hours otherwise, to send fewer requests to Google. An account counts as in use if one of these is true:

- it has a new answer since the last check
- a task is running
- its desktop app is open
- one of its projects in WSL or over SSH was opened within 24 hours

The user's own `agy` may be signed in to one of the accounts. The app doesn't read which one, so all accounts count as in use when it has a new answer. While the user looks at the main window or the tray panel, every account that is due is checked. New answers are found by the last time in `agy`'s list of conversations, not by the time of the file, because a quota check changes that file too.

An account is checked again soon after one of its tasks ends, but at least 3 minutes after the last check. If a sign-in has to be renewed while offline, `agy` answers as if it were signed out. `agy login --status` then tells the two apart, and being offline doesn't count as signed out. Accounts that are signed out, suspended or need verification are no longer checked automatically. If their sign-in file still exists, they are checked once after each start of the app.

`agy usage` doesn't include the plan. After a quota check it is read by signing in once with `agy acp`, at most once a day for each account, without sending anything to a model. If `agy` doesn't name a plan, none is shown or guessed.

### Notifications

There is one notification at each of the two levels in the settings (25% and 10% by default), and one when quota is back (`alerts.rs`). There is also an early one if quota isn't low yet but will run out well before the reset at the recent pace: at least 30 minutes early for the 5-hour quota, and 12 hours for the weekly one. Levels and reset times that were announced are stored with the account, so nothing repeats after a restart. A reset time has to move by more than two hours to count as a new period.

Google sometimes refills the weekly quota early without changing the reset time. If more than 5% has been added since the last check, it counts as refilled (`history.rs`). This is announced once, and "Quota week" starts from then.

There is also one notification when an account is signed out, signed in to another Google account, suspended, in need of verification or in an unsupported region, and none again until that is solved. Failures such as being offline aren't problems of the account.

Notifications don't use Tauri's plugin, because on the desktop it can't open a window on a click. Each one carries the task, account or project it is about (`Goal` in `core.rs`), and `reach` in `window.rs` goes there. For a task it looks for the terminal first, and otherwise opens the conversation.

### Switching accounts

When quota runs out, a project can move to another account (`switch.rs`). This is off by default ([rules and reasons](notes/implemented/2026-12-23-switch-account-when-empty.md), in Chinese).

## Removing an account

The folder is renamed first. That fails while a program is using it, and then nothing is deleted. After that, the SSH link, the sign-in files and the desktop app's window data are deleted, and the rest goes to the recycle bin.

## Texts and languages

All texts are in JSON files. For the window, each language has a folder with a file for each part of the app, and `apps/desktop/src/locales.ts` puts them together. For everything outside the window, each language has one file. [glossary.md](glossary.md) says where they are, which words to use and how to add a language. `apps/desktop/src/i18n.ts` and `crates/core/src/lang.rs` choose the language in the same way: the one in the settings, otherwise the system's. For Chinese, the script counts more than the region. Missing texts are shown in English. `apps/desktop/scripts/locales.mjs` checks all files during `npm run build`.

`lang::text` reads the settings, so the store must not be locked when it is called.

## Code

The repository uses npm workspaces, and each part is a project of its own:

| Location | Content |
|---|---|
| `apps/desktop` | The desktop app: `src` is the interface, `src-tauri` has the windows, tray, notifications and the commands for the interface |
| `crates/core` | Backend code that needs no window: accounts, quota, sign-in, opening projects and the desktop app, switching, tasks. Notifications and web pages go to the desktop app through `Host` in `core.rs`. It doesn't depend on Tauri, which CI checks |
| `crates/cli` | All of the command line, which only depends on `crates/core`. `src-tauri/src/bin` only has an entry point, so that Tauri puts it into the installers with the main program |
| `packages/ui` | Components and values such as colors and fonts, see [design.md](design.md) (in Chinese). It doesn't call the backend and knows nothing about accounts, projects or quota. Names of styles and variables start with `ui-` |
| `apps/gallery` | Shows the components in a browser. Not part of the app |
| `apps/vscode` | The VS Code extension. It only runs the command line, doesn't read account folders and doesn't go online |

Paths below start at `apps/desktop`. `.rs` files without a folder are mostly in `crates/core/src`. `hotkey.rs`, `lib.rs`, `news.rs`, `notify.rs`, `shortcut.rs`, `tray.rs` and `window.rs` are in `src-tauri/src`. There is a `store.rs` in both.

| File | Purpose |
|---|---|
| `store.rs` | In the core: reads and writes `state.json` and tells listeners about changes, without knowing about windows or the tray. In the desktop app: passes these on to the interface and the tray, and holds state only windows need |
| `alerts.rs` | Quota and account notifications |
| `lang.rs` | Texts outside the window |
| `agy.rs` | Finds and runs `agy` and sorts its errors. `agy models` takes about 10 seconds, so its result is stored in `models.json` in the account's folder and read at most once a day. A project opens right away if its model is in a list from the last 7 days. The file is deleted after a change of plan or a new sign-in |
| `alone.rs` | Keeps a program from starting others, for quota checks |
| `news.rs` | With "Check for new versions every day" on, looks once a day for new prices and the latest version of `agy`, without sending any user data. The version comes from the redirect of GitHub's release page. `agy` has a new version almost daily, so the window only mentions it when one of the first two numbers changes. Settings always show it |
| `accounts.rs` | Adds, changes, removes and checks accounts |
| `launch.rs` | Opens projects in a terminal on each system, see [below](#opening-projects-launchrs) |
| `desktop.rs`, `hub.rs` | Open the desktop app and check its account |
| `share.rs` | Shares Skills, plugins and MCP servers and takes over the appearance. Updates shared MCP servers before an account opens. If the file can't be read, the old servers stay and the user is told what to fix |
| `jsonc.rs` | Reads and writes `agy`'s settings files. Like `agy`, it accepts comments, extra commas and a BOM (each compared with 1.5.28 and 1.6.4). Changes keep comments, order and spaces. Errors never quote the file, which may contain keys |
| `switch.rs` | Moves a project and its last conversation to another account when quota runs out. If both accounts continued the same conversation, both versions are kept |
| `search.rs` | Searches the terminal conversations of all accounts, reading only `agy`'s list and transcripts. What tools return isn't searched: the type at the start of a line is read first, and anything but a message isn't parsed. Reads up to 4 conversations at once. A new search from the same place ends the old one |
| `talks.rs` | Lists and reads conversations, see [below](#conversations-talksrs) |
| `tasks.rs` | Follows tasks, see [below](#tasks-tasksrs) |
| `awake.rs` | Keeps the computer awake, see [below](#keeping-the-computer-awake-awakers) |
| `again.rs` | Remembers which conversations are open in terminals and offers to continue them after a restart ([rules and reasons](notes/implemented/2026-12-24-open-again-after-restart.md), in Chinese) |
| `focus.rs` | Goes to the terminal of a task, see [below](#finding-a-terminal-focusrs) |
| `health.rs` | Checks whether an account has what it needs: sign-in file, folders, proxy, keys. Only looks at this computer, doesn't contact Google and doesn't read the sign-in |
| `history.rs` | Stores each quota check in `quota-history.jsonl` in the account's folder for 30 days, and estimates the recent pace and whether quota lasts until the reset. The forecast in the interface uses the same pace, see `src/limits.ts` |
| `crates/cli` | The command line. Only reads stored quota, and uses `usage.rs` and `tasks.rs` for usage and tasks. To open a project it passes the ID to the main program, which checks and opens it |
| `rules.rs` | Reads and writes rule files: `AGENTS.md` in the project's folder or `.gemini/AGENTS.md` of the account, or an existing `GEMINI.md` if there is none. Compares the content before saving and doesn't overwrite changes by others. `agy` only reads the first 24,000 bytes of each file and drops everything from the line that goes over. `src/rules.ts` uses the same rule to warn while editing |
| `agents.rs` | Lists custom agents of the project and the account, reading only name and description at the start of each file. Looks in the same places as `agy`: from the project's folder up to the root of the repository, then in the account's `.gemini` |
| `leftovers.rs` | When `agy` deletes a conversation, it only deletes the database. Transcripts and files in `brain` stay, and are deleted here. Token counts are first written to `usage-of-deleted.jsonl` in the account's folder, without titles or content, so usage doesn't change. Older leftovers only count if they aren't in the list, have neither a database nor an original, aren't open and haven't changed for a day. They are deleted after the user confirms |
| `messages.rs` | Saved first messages, for all projects or a single one, also part of backups. They only fill in the dialog and are never sent automatically |
| `plugins.rs` | Finds the commands a plugin runs by itself: `hooks.json`, `mcp_config.json`, `mcp.json` and `sidecars`. Like `agy`, it ignores upper and lower case in names and lists duplicates. `agy plugin install` turns a plugin on right away, so plugins with commands are turned off here until the user has seen the commands. A plugin that was on and is installed again without changes isn't asked about |
| `permissions.rs` | The account's permission rules for the terminal: `permissions` in its `.gemini/antigravity-cli/settings.json`. The file is read again before each change, other settings and unknown rules stay as they are, and a file that can't be understood isn't overwritten |
| `command_rules.rs` | On Windows, `agy` compares command rules with the whole command line, so `git push` doesn't stop `git push origin`. The user's command is turned into a `regex:` that works, and back when it is shown. "Never" and "Always ask first" look for the command anywhere in the line. "Allow without asking" only accepts lines that run no other command |
| `remote.rs` | Opens projects in WSL or over SSH: creates a script that runs there, keeps account folders in `~/.antigravity-agent/accounts` there, and checks the email address before starting. Sign-ins aren't copied |
| `commits.rs` | Reads recent commits, their changes and uncommitted changes with the user's own Git. Read-only, with every option in the repository's settings turned off that starts other programs. When Git compares files on disk, it runs filters named by the repository, so their names are read first and each one is emptied. If they can't be read, nothing is compared |
| `copies.rs` | The project's worktrees, see [below](#worktrees-copiesrs) |
| `usage.rs` | Counts tokens, see [below](#usage-usagers) |
| `git.rs` | The account's own Git identity and SSH key |
| `signin.rs`, `local.rs` | The two ways to sign in |
| `window.rs` | The main window, the mini window (`Mini.tsx`) and the tray panel (`Panel.tsx`). Linux doesn't report clicks on tray icons, so it only has a menu. The main window is released 60 seconds after it closes to the tray and recreated when opened. It stays alive while a dialog is open, during sign-in and while the app downloads or installs an update |
| `src/App.tsx`, `src/shell.ts` | The frame of the main window: sidebar, current page, messages and shortcuts. The state comes from the backend's `state` event, and pages read it with `useShell` |
| `src/app.css` | Loads `base.css` (basic styles of the window), the styles of `packages/ui`, and `parts.css` (styles pages need that the components don't have). Colors and fonts only use variables that start with `--ui-` |
| `src/pages/` | One file for each page. The `Page` type lists them all |
| `src/quota.ts`, `src/format.ts` | Decide what counts as low quota, and add up and format tokens and costs, for all pages |

## Details

### Opening projects (`launch.rs`)

- It can also open just a terminal. The user folder and other variables then stay as they are. Only if the account has its own Git identity does Git use `terminal.gitconfig` in the account's folder, which always includes the user's own settings first.
- On Windows, the user can choose PowerShell 7 if it is installed. The two versions quote arguments differently, so the command line is written here and passed to `agy` unchanged with `--%`.
- When `agy` continues a conversation, it changes to the account's default model, which is the one last chosen anywhere. If the project has no model or reasoning effort of its own, `--model` keeps the model of the last answer. Conversations with two models (Orchestrator) are an exception, because the transcript doesn't show which pair it was.

### Conversations (`talks.rs`)

- Lists the conversations of all accounts, in the terminal and the desktop app, and reads their content and context.
- The context comes from the last row of `gen_metadata` in the conversation's database: 1.9.10.1 is what is used, 1.9.10.4 the limit, and 1.9.10.3 the names and tokens of the parts. None of this is documented. It isn't shown if the format doesn't match, and the parts aren't shown if their sum is far from what is used.
- If all rules together exceed 20,000 tokens, `agy` leaves out the largest files and lists their paths at the end of the rules it sends to the model. That text is in 1.16 of the same row (named `user_rules`), and the files that were left out are read from there.
- If several tools are called at once, the transcript lists their results in the order of the calls. Failed steps are marked accordingly.
- Conversations archived in Antigravity have `archived:true` in `annotations/<ID>.pbtxt`. `agy`'s list doesn't say so. The file is only read.
- The list is refreshed every 10 seconds. If the size and modification time of a database haven't changed, the last known context is used without opening it.

### Tasks (`tasks.rs`)

- Reads the state of all conversations every 3 seconds, and lists tasks that are running, waiting or finished. Notifications are off by default.
- If the last step is an error (type 17 in the `steps` table), the task counts as stopped by an error, with `agy`'s reason.
- If `agy` doesn't have the conversation open (`presence/<id>.lock` isn't locked), it doesn't count as running, even if the list says so.
- Commands, timers and subagents can go on after `agy` has answered. `status` is idle by then, so `not_fully_idle` in the same table is read as well. Things meant to stay on, such as development servers, don't count. Switching and the Conversations page use the same check.
- What a task is waiting for is read from steps with state 2 in the `steps` table and from the subagents' own conversations. A task also counts as waiting when one of its subagents is.

### Keeping the computer awake (`awake.rs`)

- Off by default. It only prevents sleep after a time without use. The screen still turns off and locks, and sleep by hand or by closing the lid still works.
- Windows uses `PowerSetRequest`, macOS its own `caffeinate -i`. Linux asks the desktop environment: GNOME's interface first, then `org.freedesktop.PowerManagement`, which KDE, XFCE and others use. systemd isn't asked directly, because it may ask for a password and would also block sleep when the lid is closed.
- If the app quits or crashes, the system drops the request by itself.
- Tasks waiting for the user don't count, and neither do those that haven't saved anything for an hour, so that a stuck task doesn't keep the computer awake forever.

### Finding a terminal (`focus.rs`)

- Windows: finds the program that has the conversation locked, and has another process of this app join its console. That process briefly adds an invisible mark to the title, which identifies the tab. Only if this fails is the title from the opening used.
- macOS: looks for the tty `agy` runs in.
- Linux: there is no general way.

### Worktrees (`copies.rs`)

The code calls them copies, and the interface calls them worktrees.

**Creating**

- Git worktrees are created next to the repository in `<repository>.copies/<name>`. The project's own files and branches don't change. Only worktrees in this folder are listed and removed. Those the user made elsewhere are left alone.
- The branch can be new or an existing one. A local branch is used directly. For one that is only on a server, a local branch that tracks it is created. `git fetch` is never run automatically.
- Files that are listed in `.worktreeinclude` and ignored by Git are brought along. Other tools use the same convention.
- Ubuntu 22.04 has Git 2.34, so newer options such as `git worktree list -z` can't be used.
- The user's own `core.longpaths` applies. A worktree with very long paths could be created without it, but the user's Git and `agy` couldn't commit there (tested with 2.34 and 2.55). If creating fails, the new branch is deleted again.

**Removing**

- The branch created for a worktree is noted in `antigravity-agent-branch`, in Git's folder for that worktree. Only this branch is deleted, and those that existed before stay. For older worktrees without the file, the name of the folder decides. If the file can't be read, no branch is deleted.
- The user has to confirm if there are uncommitted files, or commits on a branch about to be deleted that exist nowhere else. The same goes if Git can't tell.
- Git refuses to remove any worktree that has used submodules, because it doesn't look inside. They are checked here for commits that neither the server nor the project's own copy has, and for stashes and uncommitted files. Only if there are none is `--force` used. Otherwise they count as work that exists only there.
- On Windows, junctions such as those made by `npm link` are deleted first. Git for Windows before 2.54 follows them and deletes the files they lead to, and later versions leave them on disk.
- Git can't delete names Windows reserves, such as the file `> NUL` makes, or names that end in a dot or a space. These are deleted here first too.
- Git for Windows only handles paths of up to 260 characters by default, and neither sees nor deletes longer new files. `core.longpaths` is therefore turned on for checking and removing. If Git can't open a folder, the result counts as unknown.

**Creating one again**

- `agy` only runs commands in the folder where a conversation began. Without it all of them fail (tested with 1.6.3 and 1.6.4, and `--add-dir` doesn't help). A removed worktree can therefore be created again in the same place.
- If its branch still exists, it is used. If it is in use elsewhere, a new branch starts from it. If it is gone, a new one starts from the project's current commit.
- The original branch is in 1.4 of `trajectory_metadata_blob` in the conversation's database, as of the start of the conversation. If it can't be read, the name of the folder is used. `projectOf` in `talks.ts` uses the same rule to count a worktree's conversations and usage towards the project.

### Usage (`usage.rs`)

**What is counted**

- Counts the tokens in transcripts by account, conversation, folder and model. A conversation that was copied when switching accounts only counts once.
- Subagents have their own conversations. Their usage counts towards the conversation that first started them. Side questions are separate conversations too, but not in `agy`'s list. They count towards the conversation in which they were asked.
- When a conversation is forked in the web interface, `agy` copies the earlier transcript. Answers with the same step, time, model and tokens that are older than the start of the new conversation count as copied, and only count for the original. The start comes from `trajectory_metadata_blob`.
- When an account is removed and the user keeps its usage, its token counts, times, models and folders go to `removed-accounts` in the app's data folder, in the format of `usage-of-deleted.jsonl`. It isn't recorded which account it was, and all of them are shown as one entry.
- If the user turns it on, conversations in T3 Code, Orca and the user's own Antigravity are counted too, each as one entry, because their transcripts don't say which Google account was used.

**Speed**

- The time to the first token and the speed come from `metadata` in the `steps` table: fields 1, 6 and 7 are when the request was sent, the first token arrived and the answer was complete. They are matched to the transcript by step number, and left out if the request times differ by more than 2 seconds.
- Only databases of this app's accounts are read, because reading leaves `-wal` and `-shm` files next to them.
- Transcripts that were read stay in memory with their size and modification time, and aren't read again until they change.

**Prices**

- Prices and the exchange rate are in `crates/core/src/prices.json`, for both the interface and the command line. Each model can list historical and scheduled rates by UTC effective date and billing tier, including cache write rates; `crates/core/src/prices.rs` computes the API-equivalent cost, cache read savings, effective dates, and missing-item flags shared by the desktop UI, CSV export, and CLI. With "Check for new versions every day" on, the app reads this file from GitHub's master branch once a day and uses it if its date is newer. Prices can therefore change without a release: edit the values, set `checked` to the current day, and merge.
