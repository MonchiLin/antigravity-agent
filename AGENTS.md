# 开发说明

Antigravity Agent 让多个 Google 账号各自使用 Antigravity 桌面 App 和 CLI。改代码前先读 [docs/architecture.md](docs/architecture.md)。

## 命令

```sh
npm install
npm run tauri dev                    # 开发运行
npm run build                        # 类型检查并构建界面
cd src-tauri && cargo fmt --check && cargo clippy --locked -- -D warnings
```

开发时加 `-- --config '{"identifier":"com.antigravity-agent.dev"}'`，避免动到正式版的账号数据。

## 必须遵守

- 登录和刷新 token 只交给官方 `agy` 和 Antigravity。只有 `local.rs` 和 `desktop.rs` 可以复制登录文件，内容不解析、不改写、不进日志。
- 不写系统凭据，不改用户原有的 `~/.gemini`。
- 移除账号时只删它自己的登录副本，不运行 `agy logout`。
- 不做反代、账号池和自动换号（[原因](docs/notes/rejected/2026-12-22-proxy-and-account-rotation.md)）。
- 界面文字三种语言一起改：`src/i18n.ts`。

## 提交

- 提交信息用 `类型(范围): 说明`，例如 `fix(desktop): 重新登录后清除旧登录`。
- 提交信息、分支名、issue 和 PR 不写 AI 工具的名称或署名，包括 `Co-Authored-By` 和 “Generated with”。
- 一个问题对应一个 issue、一个 `fix/编号-简短说明` 分支和一个 PR，PR 里写 `Fixes #编号`。
- 同一原因造成的多个现象合成一个 issue，提之前先查重。
- issue 逐个建，准备开始做时才建，不批量创建。还没开始的任务写在 [docs/roadmap.md](docs/roadmap.md)。
- 安全漏洞不提公开 issue，按 [SECURITY.md](SECURITY.md) 处理。

## 文档

| 位置 | 写什么 |
|---|---|
| `README.md`、`docs/README.en.md` | 给用户看的说明，两种语言一起改 |
| `docs/architecture.md` | 现在的实现，改了结构就同步更新 |
| `docs/roadmap.md` | 版本目标、发布条件、不做的功能，以及还没建 issue 的任务 |
| `docs/notes/` | 决定的理由和放弃的方案，[写法](docs/notes/README.md) |

每件事只写在一个地方，其他地方用链接。
