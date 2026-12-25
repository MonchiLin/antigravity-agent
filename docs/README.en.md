# Antigravity Agent

English | [简体中文](../README.md)

Use the Antigravity desktop app and CLI (`agy`) with several Google accounts, each kept separate. Work projects open with your work account and personal projects with your personal one.

![Overview: what needs attention, the quota of each account, and the details of one of them](screenshot.png)

## Features

**Accounts**

- **Separate accounts**: each account has its own sign-in, settings and conversations. They can run at the same time, and the Antigravity you already use stays as it is.
- **Desktop app for each account**: select Open App on an account to open a separate window signed in to it. The tray and desktop shortcuts can open it too.
- **Your configuration**: new accounts can use the Skills, plugins and MCP servers you already have, chosen one by one. Each account can also have its own Git identity, SSH key and network proxy.

- **Many accounts**: give accounts tags and filter by them, and refresh, open or pause several at once. A health check lists what is wrong with an account and how to fix it.
- **Permissions, rules and tools**: set for each account what `agy` may do without asking and what it never does, edit `AGENTS.md`, and add, change or remove MCP servers and plugins. Before a plugin is turned on, you see the commands it runs.

**Quota and usage**

- **Overview**: starts with what needs your attention, then the quota of each account, recent projects and today's usage.
- **Quota**: see what each account has left for 5 hours and for the week, and when that resets, also in the panel of the tray icon and in a mini window that stays on top. You are notified when quota is low and when it is back.
- **History and forecast**: see how quota changed, and whether it is likely to run out before the reset. Compare week by week how much work each 1% was good for.
- **Usage statistics**: tokens and cache hits by account, project and model, with an estimate at API prices, for any period or for the current quota week, how fast each model answers, whether a plan is worth its price, a picture of any period to share, the activity of the last six months, and a CSV export.
- **Switching accounts when quota runs out**: off by default, see [the risks](#switching-accounts-when-quota-runs-out). Every switch is listed.

**Projects**

- **Projects tied to accounts**: choose an account for a folder, then select Open to start `agy` there in a terminal. First messages you use often can be saved. You can set a default model, permissions, the sandbox, more folders, a custom agent and when a long conversation is summed up, or have the account chosen by folder.
- **Project details**: the conversations and Git commits of a project on one timeline, with the tokens and cost.
- **Working copies**: when several tasks change a project at the same time, each gets a Git worktree with a folder and a branch of its own, new or one you already have. You can see what changed in it, or open a terminal there that commits as the account of the project. Before one is removed, it is checked for work that is nowhere else. To go on with a conversation from a removed copy, you can make the copy again in the same place.
- **WSL and SSH**: for projects in WSL or on another computer, `agy` runs there, with accounts kept apart in the same way.
- **Conversations**: read and search those of all accounts in one place, also by their ID, pin the ones you come back to, put others away, which happens by itself for those archived in Antigravity, sort them with tags, continue them with the account they belong to, copy code from them, or export them as Markdown. You see when the context is nearly full, what fills it, which rules were too long to reach the model, and how many tokens each question used and which files it changed. Old ones that take a lot of space can be shrunk without losing anything.
- **Tasks**: see what runs, waits for you or has ended, for all accounts, and go to its terminal with one click. After a restart, open the conversations that were still open all at once. Waiting tasks also appear in the overview and the panel of the tray icon. Notifications can be turned on, and the computer can be kept from falling asleep while a task runs.

**Quick actions**

- **Command palette**: press Ctrl+K (⌘K on a Mac) and type a few letters to open a project, open it once with another account, change a setting or go on with a conversation.

**Elsewhere**

- **VS Code extension**: see the quota and change a folder's account in the editor. See its [description](../apps/vscode/README.md).
- **Command line**: read the quota in scripts or status bars, or open projects. See [how to use it](command-line.md) (in Chinese); `antigravity-agent-cli --help` is in English.

## Get started

1. Install [Antigravity CLI](https://antigravity.google/download) (`agy`) 1.5.28 or later. It handles sign-in and quota. Install the desktop app too if you want to use it.
2. Download Antigravity Agent from [Releases](https://github.com/MonchiLin/antigravity-agent/releases). On macOS you can also [use Homebrew](macos.md#homebrew).
3. Select Add account, then use the sign-in `agy` already has on this computer or sign in to another Google account in your browser.
4. Select Open App on an account to use the desktop app. To use `agy` in a terminal, add a project folder, choose its account, and select Open.

On macOS, run one command before you open the app for the first time. See [Installing on macOS](macos.md).

**Only personal Google accounts are known to work.** Enterprise accounts and pay-as-you-go Google Cloud projects haven't been tested: signing in, quota and opening projects may not work. Signing in with an API key or Application Default Credentials isn't supported.

## How sign-ins are stored

- **Sign in with Google**: the official `agy` handles it and writes the sign-in to that account's folder. This app doesn't read it.
- **Use this computer's sign-in**: when you select it, the app reads agy's current sign-in once and copies it unchanged to that account's folder. The two are then used separately, and removing the account here deletes only the copy.

Sign-ins are never uploaded, and quota comes from the official `agy usage` command. The first time you open the desktop app with an account, it gets a copy of that account's `agy` sign-in.

Account folders are in:

| System | Location |
|---|---|
| Windows | `%LOCALAPPDATA%\com.antigravity-agent.app\accounts` |
| macOS | `~/Library/Application Support/com.antigravity-agent.app/accounts` |
| Linux | `~/.local/share/com.antigravity-agent.app/accounts` |

Good to know:

- Google's terms don't allow Antigravity tokens to be used directly in third-party software. Use this computer's sign-in copies a token. Only Google's own apps use it, but your account may still be at risk. To avoid that, choose Sign in with Google.
- Sign-ins are stored as files, so any program that can read your user folder can read them. Don't sync the account folders to cloud storage.
- Keeping accounts apart relies on Antigravity's `AGY_CLI_FORCE_FILE_TOKEN_STORAGE` switch. Google doesn't document it, and it may change.
- `agy` and the desktop app opened from here use the account's own home folder. Git, npm, Cargo, Go and Gradle use your settings by default. Turn on SSH keys in the account's settings if you need them. An account can also have its own Git name, email and SSH key.

## Switching accounts when quota runs out

When a project's account is nearly used up, the project and its last conversation can move to another account. This is **off by default**. You turn it on in Settings, and it only switches between the accounts you choose.

**Google [doesn't support rotating accounts](https://antigravity.google/docs/faq), and accounts that take part may be suspended. Decide for yourself whether to use it.** The last conversation is copied to the other account, so don't mix work and personal accounts.

- **Offer another account**: a switch button appears next to the project, and nothing happens until you select it.
- **Switch automatically**: switches once the current task is done, including commands and subagents in the background, then continues the conversation in a new terminal.

It only affects projects opened from this app. The sign-in already on your computer and the desktop app stay as they are.

This project isn't affiliated with Google. It has no proxy or account pool. Follow the [Antigravity terms](https://antigravity.google/terms).

## Upgrading from 1.x

Version 2.0 no longer replaces the sign-in on your computer. It runs each account separately, so **you have to add your accounts again**. Accounts and exported files from 1.x can't be imported.

1. Install 2.0:

   | How you installed 1.x | How to upgrade |
   |---|---|
   | Windows installer, macOS | Update from within 1.x, or install the new download over it |
   | Windows portable | There is no portable 2.0. Use the installer, then delete the old exe |
   | Linux deb | The update in 1.x can't install it. Download and install the new deb |
   | Linux Flatpak | There is no Flatpak of 2.0. Uninstall it, then use the deb or the AppImage |

2. Install `agy` and add your accounts as described in [Get started](#get-started).
3. If you used the editor extension, install the new `.vsix` from [Releases](https://github.com/MonchiLin/antigravity-agent/releases). It replaces the old one, which can't connect to 2.0.
4. Once you no longer need 1.x, delete the `.antigravity-agent` folder in your user folder. It holds the accounts of 1.x including their sign-ins. Version 2.0 neither reads nor deletes it.

Your usual Antigravity keeps the account it is signed in with now, its settings and its conversations. 1.x is no longer maintained, so please upgrade soon.

## Development

To contribute, please describe your change in an issue first, and open a pull request once it was agreed to, see [Contributing](../CONTRIBUTING.md). The [architecture](architecture.md) and the [rules for code and commits](../AGENTS.md) are in Chinese.

You need Node.js, Rust and [Tauri's system dependencies](https://tauri.app/start/prerequisites/).

```sh
npm install
npm run tauri dev
```

## License

[MIT](../LICENSE)
