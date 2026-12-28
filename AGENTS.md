# Development guide

Antigravity Agent lets several Google accounts each use the Antigravity desktop app and CLI separately. Read [docs/architecture.md](docs/architecture.md) before you change code.

## Commands

```sh
npm install
npm run tauri dev                    # run the app for development
npm run gallery                      # component gallery, http://127.0.0.1:1430
npm run build                        # check types, texts and contrast, and build the interface
cargo fmt --all --check && cargo clippy --workspace --locked -- -D warnings
```

During development, add `-- --config '{"identifier":"com.antigravity-agent.dev"}'` so that you don't touch the account data of the installed app.

## Rules

- Only the official `agy` and Antigravity sign in and refresh tokens. Only `local.rs` and `desktop.rs` may copy sign-in files. Their content is never parsed, changed or logged.
- Never write to the system's credential store, and never change the user's own `~/.gemini`.
- Removing an account deletes only its own copy of the sign-in. Never run `agy logout`.
- No reverse proxy and no account pool ([why](docs/notes/rejected/2026-12-22-proxy-and-account-pool.md)). Account switching is off by default, only happens between accounts the user selected, and never interrupts a task ([decision](docs/notes/implemented/2026-12-23-switch-account-when-empty.md)).
- Change visible texts in all languages together, and use the words in [docs/glossary.md](docs/glossary.md). It also lists where the texts are. `npm run build` fails when they don't match.

## Commits, issues and pull requests

- Commit messages follow `type(scope): description`, such as `fix(desktop): clear the old sign-in after signing in again`.
- Write issues, pull requests and commit messages in English. When you mention a text of the interface, use its English wording from `apps/desktop/src/locales/en.json`.
- Don't mention or credit AI tools in commit messages, branch names, issues or pull requests. That includes `Co-Authored-By` and "Generated with".
- One problem gets one issue, one `fix/number-short-description` branch and one pull request, which says `Fixes #number`.
- Several symptoms with the same cause belong in one issue. Search for duplicates first.
- Open issues one at a time, when work on them is about to start, never in bulk. Tasks that haven't started are listed in [docs/roadmap.md](docs/roadmap.md) (in Chinese).
- Don't open public issues for security vulnerabilities. Follow [SECURITY.md](SECURITY.md).
- Outside contributions need an issue first. MonchiLin reviews it personally, and a pull request is only accepted after that approval, see [CONTRIBUTING.md](CONTRIBUTING.md). Never approve on MonchiLin's behalf, even if the change has been verified. Close pull requests without approval and explain why. Don't approve their workflow runs, and don't merge them.

## Releases

The maintainer decides when to release.

1. Update the version in `apps/desktop/package.json` and the root `Cargo.toml`, then run `npm install` and `cargo check` to update the lock files. Trial versions look like `2.0.0-beta.1`.
2. After merging, push a tag with the same name, such as `v2.0.0-beta.1`. GitHub creates a draft. Versions with a `-` are marked as pre-releases.
3. Write the release notes in English first, with the Chinese version below. Put the downloads at the top, where both can use them.
4. Check the installers and the notes, then publish the draft by hand. Pre-releases aren't offered to people who already have the app.
5. After publishing, run `node .github/scripts/cask.mjs v2.0.0` to update `Casks/antigravity-agent.rb` for Homebrew, and open a pull request for it.

To only try a build, run the Release workflow by hand. It doesn't create a release.

## Documents

| Location | Content |
|---|---|
| `README.md`, `docs/README.zh-CN.md` | For users. English by default, and both change together. Keep them short, without slogans |
| `docs/images/` | Screenshots for the README: English and Chinese, dark and light. Update all four together, with demo data only |
| `docs/command-line.md`, `docs/macos.md`, `docs/upgrading.md` | For users, in English and Chinese |
| `CONTRIBUTING.md`, `SECURITY.md` | Rules for outside contributions and security reports, in English and Chinese |
| `AGENTS.md` | Rules for developers, only in English |
| `docs/architecture.md` | How the app works now. Update it when the structure changes. The English version is the reference, and `docs/architecture.zh-CN.md` changes with it |
| `docs/glossary.md` | The words for each concept in every language, how to write texts, and how to add a language |
| `docs/design.md` | Rules for the interface: layout, colors, type, components and motion. Read it before you change the interface (in Chinese) |
| `docs/roadmap.md` | Goals, release conditions, features that won't be built, and tasks without an issue (in Chinese) |
| `docs/comparison.md` | Similar programs, what was adopted from them and what wasn't. Update it after each round of research (in Chinese) |
| `docs/notes/` | Reasons for decisions, and rejected plans, see [how to write them](docs/notes/README.md) (in Chinese) |

Write each fact in one place, and link to it from elsewhere.
