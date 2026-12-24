# Antigravity Agent

[English](docs/README.en.md) | 简体中文

让多个 Google 账号各自使用 Antigravity 桌面 App 和 CLI（`agy`），互不影响。工作项目用工作账号，个人项目用个人账号，打开项目时自动对应。

![概览：需要处理的事、各账号的额度，以及一个账号的详情](docs/screenshot.png)

## 功能

**账号**

- **账号独立**：每个账号有自己的登录、设置和对话，可以同时打开，也不影响你平时用的 Antigravity。
- **桌面 App 多开**：在账号上点“打开 App”，会用这个账号打开一个独立窗口。也可以从托盘或桌面快捷方式打开。
- **沿用配置**：新账号可以使用你已有的 Skills、插件和 MCP 服务，逐项选择。每个账号也可以有自己的 Git 身份、SSH 密钥和网络代理。

- **管理多个账号**：给账号加标签并按标签筛选，一次刷新、打开或停用多个账号。健康检查会逐项列出问题和解决办法。

**额度和用量**

- **概览**：打开就能看到需要处理的事、各账号的额度、最近的项目和今天的用量。
- **额度**：集中查看各账号 5 小时和每周的剩余额度及重置时间，点托盘图标打开的面板和置顶小窗里也能看到。快用完和恢复时会提醒。
- **历史和预测**：查看额度的变化，并估计会不会在重置前用完。
- **用量统计**：按账号、项目和模型统计 token 和缓存命中，折算成 API 费用，查看最近半年的活跃度，可以导出 CSV。
- **额度不足时换账号**：默认关闭，见[下方的风险说明](#额度不足时换账号)。换过的账号都有记录。

**项目**

- **项目绑定账号**：给文件夹选好账号，点“打开”就会在终端里用这个账号启动 `agy`。可以设置默认模型和权限，也可以按文件夹自动选择账号。
- **项目详情**：在一条时间线上查看项目的对话和 Git 提交，以及它用掉的 token 和费用。
- **工作副本**：几个任务要同时改一个项目时，给每个任务开一个 Git worktree，各有自己的文件夹和分支。移除前会检查有没有只在那里的改动。
- **WSL 和 SSH**：项目在 WSL 或另一台电脑上时，`agy` 在那边运行，账号同样分开。
- **对话**：在一处查看和搜索所有账号的对话，用原来的账号继续，或导出 Markdown。上下文快满时会提示。
- **任务**：看到所有账号正在运行、等你确认和已结束的任务，一键转到对应的终端。等你确认的任务也会出现在概览和托盘面板里，还可以开启系统通知。

**快速操作**

- **命令面板**：按 Ctrl+K（macOS 为 ⌘K），输入几个字就能打开项目、换个账号打开一次、切换设置或继续某个对话。

**在其他地方使用**

- **VS Code 扩展**：在编辑器里查看额度、更换文件夹使用的账号，见[说明](apps/vscode/README.md)。
- **命令行**：在脚本或状态栏里读取额度，或打开项目，见[用法](docs/command-line.md)。

## 开始使用

1. 安装 [Antigravity CLI](https://antigravity.google/download)（`agy`）1.5.28 或更高版本，登录和查询额度都要用到。要用桌面 App 的话也一并安装。
2. 从 [Releases](https://github.com/MonchiLin/antigravity-agent/releases) 下载并安装 Antigravity Agent。macOS 也可以[用 Homebrew 安装](docs/macos.md#homebrew)。
3. 点“添加账号”，直接使用本机 `agy` 已有的登录，或在浏览器里登录另一个 Google 账号。
4. 点账号上的“打开 App”使用桌面 App，或添加项目文件夹、选择账号，在终端里使用 `agy`。

macOS 首次打开前要先运行一条命令，见 [macOS 安装说明](docs/macos.md)。

## 登录信息如何保存

- **登录 Google**：由官方 `agy` 完成，登录信息由它写入该账号的文件夹，本软件不读取。
- **使用本机登录**：只在你点击时读取一次 `agy` 当前的登录，原样复制到该账号的文件夹。之后两边各自使用，在这里移除账号只删除副本。

登录信息不会上传，查询额度用的是官方命令 `agy usage`。第一次用某个账号打开桌面 App 时，会把该账号的 `agy` 登录复制一份给它。

账号文件夹的位置：

| 系统 | 位置 |
|---|---|
| Windows | `%LOCALAPPDATA%\com.antigravity-agent.app\accounts` |
| macOS | `~/Library/Application Support/com.antigravity-agent.app/accounts` |
| Linux | `~/.local/share/com.antigravity-agent.app/accounts` |

需要知道的几点：

- Google 的条款禁止在第三方软件中直接使用 Antigravity 的 token。“使用本机登录”会复制 token，虽然只交给官方客户端使用，仍可能有账号风险。介意的话请用“登录 Google”。
- 登录信息以文件形式保存，能读取你用户目录的程序也能读到它。不要把账号文件夹同步到网盘。
- 账号隔离用到了 Antigravity 的 `AGY_CLI_FORCE_FILE_TOKEN_STORAGE` 开关。官方文档没有介绍它，以后可能会变。
- 在这里打开的 `agy` 和桌面 App 使用账号自己的用户目录。Git、npm、Cargo、Go 和 Gradle 默认沿用你的配置；SSH 密钥需要在账号设置里开启。也可以给账号单独设置 Git 姓名、邮箱和 SSH 密钥。

## 额度不足时换账号

项目的账号快用完时，可以把项目和最近的对话一起换到另一个账号。这个功能**默认关闭**，在设置里开启，并且只在你选定的账号之间切换。

**官方[不支持轮换账号](https://antigravity.google/docs/faq)，参与切换的账号可能被停用，请自己判断是否使用。** 换账号时，最近的对话会复制过去，所以不要把工作和个人账号选在一起。

- **提示换账号**：项目旁边出现“换到……”，点一下才换。
- **自动换账号**：等当前任务结束后自动换，并在新终端里继续原来的对话。

只影响从本软件打开的项目，不改电脑里原来的登录，也不影响桌面 App。

本项目与 Google 无关，不提供反代或账号池，请遵守 [Antigravity 服务条款](https://antigravity.google/terms)。

## 从 1.x 升级

2.0 不再替换系统里的登录，而是让每个账号独立运行，所以**账号要重新添加**。1.x 的账号和导出的配置文件都不能导入。

1. 安装 2.0：

   | 1.x 的安装方式 | 怎么升级 |
   |---|---|
   | Windows 安装版、macOS | 在 1.x 里点更新，或下载新安装包覆盖安装 |
   | Windows 便携版 | 2.0 没有便携版，请下载安装版，再删除旧的 exe |
   | Linux deb | 1.x 里的更新装不上，请下载新的 deb 安装 |
   | Linux Flatpak | 2.0 不提供 Flatpak，请先卸载，再安装 deb 或使用 AppImage |

2. 按[开始使用](#开始使用)安装 `agy` 并添加账号。
3. 用过编辑器扩展的话，从 [Releases](https://github.com/MonchiLin/antigravity-agent/releases) 下载新的 `.vsix` 安装，会替换旧扩展。旧扩展连不上 2.0。
4. 确认不再需要 1.x 后，删除用户目录里的 `.antigravity-agent` 文件夹。里面是 1.x 的账号，含有登录信息，2.0 不会读取，也不会替你删除。

你平时用的 Antigravity 保持现在登录的账号，设置和对话都不变。1.x 不再维护，请尽快升级。

## 开发

实现见[架构说明](docs/architecture.md)，提交规则见 [AGENTS.md](AGENTS.md)。

需要 Node.js、Rust 和 [Tauri 的系统依赖](https://tauri.app/start/prerequisites/)。

```sh
npm install
npm run tauri dev
```

## 许可

[MIT](LICENSE)
