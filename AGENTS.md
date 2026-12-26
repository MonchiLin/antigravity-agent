# 开发说明

Antigravity Agent 让多个 Google 账号各自使用 Antigravity 桌面 App 和 CLI。改代码前先读 [docs/architecture.md](docs/architecture.md)。

## 命令

```sh
npm install
npm run tauri dev                    # 开发运行
npm run gallery                      # 组件预览页，http://127.0.0.1:1430
npm run build                        # 类型检查，构建界面，并检查文字对比度
cargo fmt --all --check && cargo clippy --workspace --locked -- -D warnings
```

开发时加 `-- --config '{"identifier":"com.antigravity-agent.dev"}'`，避免动到正式版的账号数据。

## 必须遵守

- 登录和刷新 token 只交给官方 `agy` 和 Antigravity。只有 `local.rs` 和 `desktop.rs` 可以复制登录文件，内容不解析、不改写、不进日志。
- 不写系统凭据，不改用户原有的 `~/.gemini`。
- 移除账号时只删它自己的登录副本，不运行 `agy logout`。
- 不做反代和账号池（[原因](docs/notes/rejected/2026-12-22-proxy-and-account-pool.md)）。换账号默认关闭，只在用户选定的账号之间进行，不打断任务（[决定](docs/notes/implemented/2026-12-23-switch-account-when-empty.md)）。
- 界面文字三种语言一起改：`apps/desktop/src/i18n.ts`。

## 提交

- 提交信息用 `类型(范围): 说明`，例如 `fix(desktop): clear the old sign-in after signing in again`。
- issue、PR 和提交信息用英文写。提到界面文字时，用 `apps/desktop/src/i18n.ts` 里的英文说法。
- 提交信息、分支名、issue 和 PR 不写 AI 工具的名称或署名，包括 `Co-Authored-By` 和 “Generated with”。
- 一个问题对应一个 issue、一个 `fix/编号-简短说明` 分支和一个 PR，PR 里写 `Fixes #编号`。
- 同一原因造成的多个现象合成一个 issue，提之前先查重。
- issue 逐个建，准备开始做时才建，不批量创建。还没开始的任务写在 [docs/roadmap.md](docs/roadmap.md)。
- 安全漏洞不提公开 issue，按 [SECURITY.md](SECURITY.md) 处理。
- 外部贡献必须先提 issue，由 MonchiLin 本人审核，本人同意后才接受对应的 PR，见 [CONTRIBUTING.md](CONTRIBUTING.md)。不要替本人答应，即使改动已经验证过是对的。没有本人同意的 PR，说明原因后关闭，不批准运行检查，也不合并。

## 发布

由维护者决定何时发布。

1. 更新 `apps/desktop/package.json` 和 根目录 `Cargo.toml` 里的版本号，运行 `npm install` 和 `cargo check` 更新锁文件。试用版用 `2.0.0-beta.1` 这样的版本号。
2. 合并后推送同名标签，例如 `v2.0.0-beta.1`。GitHub 会生成草稿，带 `-` 的版本标为预发布。
3. 检查安装包和说明后，手动发布草稿。预发布版不会推送给已安装的用户。
4. 发布后运行 `node .github/scripts/cask.mjs v2.0.0`，把 Homebrew 用的 `Casks/antigravity-agent.rb` 更新到这个版本，再提一个 PR。

只想试构建时，手动运行 Release 工作流，它不会创建 Release。

## 文档

| 位置 | 写什么 |
|---|---|
| `README.md`、`docs/README.zh-CN.md` | 给用户看的说明，默认英文，两种语言一起改。保持简短，不写口号 |
| `docs/images/` | README 的截图，有中英文、深色和浅色四张，一起更新，只用演示数据 |
| `docs/upgrading.md` | 从 1.x 升级的步骤，两种语言写在一起 |
| `CONTRIBUTING.md` | 外部贡献的规则，两种语言写在一起 |
| `docs/architecture.md` | 现在的实现，改了结构就同步更新 |
| `docs/design.md` | 界面的规则：布局、颜色、文字、组件和动效。改界面前先读 |
| `docs/roadmap.md` | 版本目标、发布条件、不做的功能，以及还没建 issue 的任务 |
| `docs/comparison.md` | 看过的同类软件、采用和没采用的功能，以及还没做的想法。每次研究后更新 |
| `docs/notes/` | 决定的理由和放弃的方案，[写法](docs/notes/README.md) |

每件事只写在一个地方，其他地方用链接。
