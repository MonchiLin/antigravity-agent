# Antigravity Agent

[English](../README.md) | 简体中文

在一台电脑上同时登录多个 Google 账号使用 Antigravity（桌面 App 和 `agy`），不用反复切换。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="images/overview-zh-CN-dark.png">
  <img src="images/overview-zh-CN-light.png" alt="概览：需要处理的任务、各账号额度和最近的项目">
</picture>

[下载 Windows、macOS、Linux 版](https://github.com/MonchiLin/antigravity-agent/releases/latest)

每个账号用独立目录保存登录信息、设置和对话，可以同时开着，不影响你原来的 Antigravity。项目文件夹绑定账号后，之后打开都会自动用它。

- 查看各账号 5 小时和本周的剩余额度，撑不到重置时会提示大概什么时候用完
- 等你确认的 `agy` 任务统一置顶，在 Windows 和 macOS 上点一下就能跳到对应终端
- 跨账号搜索对话，接着聊时自动用原账号打开
- 并行改代码时可开 Git worktree，也支持 WSL 和 SSH 项目
- 按项目和模型统计 token 用量和折算的 API 费用
- 可沿用已有的 Skills、插件和 MCP 服务，也能给账号单独设 Git 身份、SSH 密钥和代理
- 提供 [VS Code 扩展](../apps/vscode/README.md)和[命令行工具](command-line.zh-CN.md)

## 开始使用

1. 安装 [Antigravity CLI](https://antigravity.google/download)（`agy`）1.5.28 或更高版本；要用桌面 App 的话也一并装好。
2. 从 [Releases](https://github.com/MonchiLin/antigravity-agent/releases/latest) 下载安装。macOS 也能用 [Homebrew](macos.md#homebrew) 装，首次打开前先运行 [macos.md](macos.md) 里的命令。
3. 点**添加账号**，选**登录 Google** 或**使用本机登录**。
4. 点**打开 App** 启动桌面端；用 `agy` 的话，添加项目文件夹、选好账号，点**打开**即可。

目前只确认支持个人 Google 账号。企业账号和按量付费的 Google Cloud 项目没测过，不支持 API 密钥或 ADC 登录。

从 1.x 升级需要重新添加账号，详见[升级说明](upgrading.md#中文)。

## 登录信息与切换账号

登录信息只存在本机文件里，不会上传。不要把下面的目录同步到网盘：

| 系统 | 位置 |
|---|---|
| Windows | `%LOCALAPPDATA%\com.antigravity-agent.app\accounts` |
| macOS | `~/Library/Application Support/com.antigravity-agent.app/accounts` |
| Linux | `~/.local/share/com.antigravity-agent.app/accounts` |

- **登录 Google**：由官方 `agy` 直接把登录写进账号目录。
- **使用本机登录**：只复制一次 `agy` 当前的 token。Google 条款不允许第三方软件直接使用 token，可能有账号风险；介意的话请选**登录 Google**。
- **额度不足时切换账号**：默认关闭，可在设置里选**提示切换账号**（手动点）或**自动切换账号**（等当前任务结束后切），只在你选定的账号之间切换。官方[不支持轮换账号](https://antigravity.google/docs/faq)，参与的账号可能被停用。切换时最近的对话会一起复制过去，不要把工作和个人账号选在一起。

## 开发

需要 Node.js、Rust 和 [Tauri 系统依赖](https://tauri.app/start/prerequisites/)。

```sh
npm install
npm run tauri dev
```

请先建 issue，同意后再提 PR，见 [CONTRIBUTING.md](../CONTRIBUTING.md)。实现细节见[架构说明](architecture.zh-CN.md)，代码和提交规范见 [AGENTS.md](../AGENTS.md)（英文）。

想帮忙翻译的话，见[术语表](glossary.md#adding-a-language)。

---

非官方项目，与 Google 无关，请遵守 [Antigravity 服务条款](https://antigravity.google/terms)。[MIT](../LICENSE) 许可。
