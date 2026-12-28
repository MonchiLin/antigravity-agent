# Antigravity Agent

English | [简体中文](docs/README.zh-CN.md)

Run multiple Google accounts with Antigravity (desktop app and `agy` CLI) on one computer, without signing out.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/overview-en-dark.png">
  <img src="docs/images/overview-en-light.png" alt="Overview showing tasks needing attention, account quotas, and recent projects">
</picture>

[Download for Windows, macOS, or Linux](https://github.com/MonchiLin/antigravity-agent/releases/latest)

Each account gets its own home folder for sign-in, settings, and conversations, so they can all run side by side without touching your existing Antigravity. Bind a project folder to an account once, and it always opens with that account.

- 5-hour and weekly quota per account, with estimates for when you'll run out before a reset
- Tasks waiting on input float to the top across accounts (on Windows and macOS, a click jumps to the terminal)
- Cross-account conversation search that resumes under the right account
- Git worktrees for parallel tasks, plus WSL and SSH projects
- Token usage and estimated API cost by project and model
- Reuse existing Skills, plugins, and MCP servers; set a Git identity, SSH key, and proxy per account
- [VS Code extension](apps/vscode/README.md) and [command-line tool](docs/command-line.md)

## Get started

1. Install [Antigravity CLI](https://antigravity.google/download) (`agy`) 1.5.28 or later (and the desktop app if you use it).
2. Download from [Releases](https://github.com/MonchiLin/antigravity-agent/releases/latest). On macOS, you can also [install via Homebrew](docs/macos.md#homebrew). Either way, run the command in [docs/macos.md](docs/macos.md) before opening the app for the first time.
3. Click **Add account**, then pick **Sign in with Google** or **Use this computer's sign-in**.
4. Click **Open App** for the desktop app, or add a folder, choose an account, and click **Open** to launch `agy` in a terminal.

Only personal Google accounts are confirmed to work. Enterprise accounts and pay-as-you-go Google Cloud projects are untested; API keys and ADC sign-in aren't supported.

Upgrading from 1.x? You'll need to add your accounts again. See [docs/upgrading.md](docs/upgrading.md#english).

## Sign-ins and quota switching

Sign-ins are stored as local files and never uploaded. Don't sync these folders to cloud storage:

| OS | Path |
|---|---|
| Windows | `%LOCALAPPDATA%\com.antigravity-agent.app\accounts` |
| macOS | `~/Library/Application Support/com.antigravity-agent.app/accounts` |
| Linux | `~/.local/share/com.antigravity-agent.app/accounts` |

- **Sign in with Google** runs the official `agy` sign-in inside that account's folder.
- **Use this computer's sign-in** copies `agy`'s current token once. Google's terms forbid using tokens directly in third-party software, so your account may be at risk. Pick **Sign in with Google** to avoid that.
- **Quota switching** (off by default, under Settings) moves a project and its last conversation to another selected account when quota runs low. **Offer another account** shows a button, **Switch automatically** does it after the current task ends. Google [doesn't support rotating accounts](https://antigravity.google/docs/faq) and participating accounts may be suspended. Because the last conversation is copied over, don't mix work and personal accounts.

## Development

Requires Node.js, Rust, and [Tauri prerequisites](https://tauri.app/start/prerequisites/).

```sh
npm install
npm run tauri dev
```

Open an issue first, and send a PR once it's agreed to. See [CONTRIBUTING.md](CONTRIBUTING.md) for the rules, [AGENTS.md](AGENTS.md) for the code and commit guidelines, and [docs/architecture.md](docs/architecture.md) for how it works.

Want to help translate? See [docs/glossary.md](docs/glossary.md#adding-a-language).

---

Unofficial project, not affiliated with Google. Follow the [Antigravity terms](https://antigravity.google/terms). [MIT](LICENSE) license.
