# 架构

桌面程序由 Tauri（Rust）后端和 React 界面组成。后端保存账号和项目，启动官方客户端；界面只显示状态和发出操作。

## 数据位置

所有数据在系统的本地应用数据目录下，Windows 为 `%LOCALAPPDATA%\com.antigravity-agent.app`：

```
state.json                    账号、项目、设置和最近一次额度，不含登录信息
state.backup.json             上一次保存的内容，state.json 损坏时用它恢复
accounts/<账号 id>/           该账号的用户目录
  .gemini/antigravity-cli/    agy 的登录、设置和对话
  .gemini/                    桌面 App 的登录、设置和对话
  antigravity-app/            桌面 App 的窗口数据
```

## 账号隔离

启动 `agy` 或桌面 App 时，把 `HOME` 和 `USERPROFILE` 指向账号目录，并设置 `AGY_CLI_FORCE_FILE_TOKEN_STORAGE=true`。这个开关让登录保存在账号目录里，而不是所有账号共用的系统凭据。会改变登录、项目或服务地址的环境变量会先清除，清单在 `agy.rs` 的 `UNSET`。

桌面 App 另外使用 `--user-data-dir`。它按这个目录限制单个实例，所以重复打开同一账号只会唤起已有窗口。打开前会检查 App 自带的 `language_server` 是否支持上述开关，不支持就拒绝打开，避免误用系统里的登录。

所有账号共用同一份 Antigravity 程序，所以更新只交给用户平时用的 App。打开账号前，会在它的窗口数据里关闭自动检查更新（`autoCheckForUpdates`）；窗口已经开着时不改。用户在独立窗口里重新打开这个设置，下次打开时会再次关闭。

Antigravity 更新后，旧版本留下的缓存可能让窗口白屏。所以程序文件变化后第一次打开账号时，会清掉该账号的网页和显卡缓存，清单在 `desktop.rs` 的 `CACHES`；登录、设置、对话和 Cookie 不在其中。

开关存在不等于登录正确，所以打开 App 后还会核对账号（`hub.rs`）。App 把本地服务的地址写在账号自己的目录里，向它查询当前登录的邮箱，与账号不一致就警告，查不到就显示“未能核对”。返回内容不含登录凭据。打开后一分钟内异常退出，会提示查看日志。

账号的窗口是否开着，看它数据目录里的锁文件，每 3 秒检查一次，所以重启本软件后也能识别。关闭窗口用正常退出的方式，不强制结束。

用户目录变了以后，Git 等工具找不到原来的配置。`share_dev_config` 用环境变量把 Git、npm、Cargo、Rustup、Go 和 Gradle 指回真实位置；`share_ssh` 在账号目录里建立到 `~/.ssh` 的链接。

账号可以有自己的 Git 姓名、邮箱和 SSH 密钥（`git.rs`）。打开账号前，在账号目录里生成 `account.gitconfig`，先引入用户自己的 Git 配置，再覆盖这几项，并让 `GIT_CONFIG_GLOBAL` 指向它。选择的密钥不存在时不打开，避免用别的密钥推送。

`agy` 也做同样的检查，不支持就不登录、不查额度、不打开项目。每次使用前比对文件大小和修改时间，`agy` 更新后会重新检查。

官方没有公开说明这个开关，所以 GitHub 每天用最新版 `agy` 检查一次（`.github/scripts/check-isolation.mjs`）：在系统凭据里放一份假登录，确认账号目录里的 `agy` 读不到它。失效时自动建 issue。

Skills 和插件用 Antigravity 自己的 `skills.json`、`plugins.json` 共享（`share.rs`），里面登记用户原来的目录。不复制也不建链接，所以移除账号不会影响原来的文件，用户以后新增的内容也会自动出现。

MCP 没有这种登记方式，所以把选中的服务复制到账号自己的 `mcp_config.json`，密钥也一起复制，否则服务用不了。账号里已有的同名服务不会被替换。打开账号前会同步一次，用户换了密钥也能跟上。界面只拿到服务名称和类型，不拿到内容。

账号第一次打开桌面 App 时，会沿用用户自己的主题、字号和对比度，只补上账号里没有的项。可以沿用的设置在 `share.rs` 里逐项列出；自动执行、沙箱、文件访问和权限授权不在其中，由每个账号自己决定。

## 登录

- **登录 Google**（`signin.rs`）：运行 `agy login --no-browser`，取出链接交给用户，再把授权码传回 `agy`。一个链接只能用一次，失败后要重新开始。
- **使用本机登录**（`local.rs`）：按 `agy` 自己的查找顺序读取当前登录，原样写入账号目录，并沿用本机的 `installation_id`。
- **桌面 App**（`desktop.rs`）：它和 `agy` 的登录格式相同、文件名不同。首次打开时复制一份，之后由 App 自己维护；在本软件里重新登录会清掉这份，下次打开重新复制。

新账号的目录带有 `.pending-sign-in` 标记，确认登录成功后才去掉。带标记的目录会在失败、取消或下次启动时删除。

`agy` 的报错在 `agy.rs` 的 `classify` 里归类。显示给用户的详情会先去掉邮箱、链接参数和像凭据的内容，因为用户会把它贴到 issue 里。

## 额度

在账号目录里运行 `agy usage --json`。各账号依次查询，默认每 15 分钟一次。已退出登录、被停用或需要验证的账号不再自动查询。

额度低于 25% 和 10% 时各提醒一次，恢复后再提醒一次（`alerts.rs`）。提醒过的档位和重置时间存在账号里，重启后不重复；重置时间变化超过两小时才算新的周期。通知不经过 Tauri 的插件，因为它在桌面端不支持点击后打开窗口。每条通知都带着它说的是哪个任务、账号或项目（`core.rs` 的 `Goal`），点击后由 `window.rs` 的 `reach` 转过去：任务先找终端，找不到再打开对话。

额度不足时可以把项目换到另一个账号（`switch.rs`），默认关闭，[规则和原因](notes/implemented/2026-12-23-switch-account-when-empty.md)另有记录。

`agy usage` 不返回套餐，所以查到额度后再用 `agy acp` 登录一次来读取，每个账号每天最多一次，不向模型发送内容。`agy` 没有给出套餐时不显示，也不猜测。

## 移除账号

先给目录改名；仍有程序占用时改名会失败，此时什么都不删。随后删除 SSH 链接、登录文件和桌面 App 的窗口数据，其余内容移到回收站。

## 代码

仓库用 npm workspaces 管理，每个部分是一个独立的项目：

| 位置 | 内容 |
|---|---|
| `apps/desktop` | 桌面软件：`src` 是界面，`src-tauri` 是窗口、托盘、通知和给界面的命令 |
| `crates/core` | 不需要窗口的后端代码：账号、额度、登录、打开项目和桌面 App、换账号、任务。发通知和打开网页通过 `core.rs` 里的 `Host` 交给桌面端。不依赖 Tauri，CI 会检查 |
| `crates/cli` | 命令行程序的全部代码，只依赖 `crates/core`。`src-tauri/src/bin` 里只有一个入口，这样 Tauri 会把它和主程序一起放进安装包 |
| `packages/ui` | 界面组件和颜色、字体等数值，规则见 [design.md](design.md)。不调用后端，也不知道账号、项目和额度。样式和变量的名称都以 `ui-` 开头 |
| `apps/gallery` | 组件预览页，在浏览器里查看，不随软件发布 |
| `apps/vscode` | VS Code 扩展，只调用命令行程序，不读取账号文件夹，也不联网 |

下面的路径从 `apps/desktop` 算起。没写目录的 `.rs` 文件大多在 `crates/core/src`；`hotkey.rs`、`lib.rs`、`notify.rs`、`shortcut.rs`、`tray.rs` 和 `window.rs` 在 `src-tauri/src`。`store.rs` 两边都有。

| 文件 | 职责 |
|---|---|
| `store.rs` | 核心里的读写 `state.json`，每次改动后通知监听者，不知道窗口和托盘。桌面端的把通知接到界面和托盘，并保存只有窗口需要的状态 |
| `alerts.rs`、`lang.rs` | 额度提醒，以及托盘和通知的文字语言 |
| `agy.rs` | 查找和运行 `agy`，把它的报错归类 |
| `accounts.rs` | 账号的增删改和额度刷新 |
| `launch.rs` | 在各系统的终端里打开项目 |
| `desktop.rs`、`hub.rs` | 打开桌面 App，核对它登录的账号 |
| `share.rs` | 共享 Skills、插件和 MCP 服务，沿用外观设置 |
| `switch.rs` | 额度不足时，把项目和最近的对话换到另一个账号 |
| `search.rs` | 搜索所有账号在终端里的对话，只读 agy 的对话列表和对话记录 |
| `talks.rs` | 列出所有账号在终端和桌面 App 里的对话，读取内容和上下文占用。占用来自对话数据库 `gen_metadata` 最后一行的 1.9.10.1（已用）和 1.9.10.4（上限），官方没有说明，格式不符时不显示 |
| `tasks.rs` | 每 3 秒读取所有账号的对话状态，列出正在运行、等待确认和已结束的任务。对话没有被 agy 打开（`presence/<编号>.lock` 没有上锁）时，即使列表写着“正在运行”也不算。通知默认关闭 |
| `focus.rs` | 转到任务所在的终端。Windows 按标签页标题查找，macOS 按 agy 所在的 tty 查找，Linux 没有通用办法 |
| `health.rs` | 检查账号需要的东西是否齐全：登录文件、文件夹、代理、密钥。只看本机，不联系 Google，也不读取登录内容 |
| `history.rs` | 把每次查到的额度记在账号文件夹的 `quota-history.jsonl`，保留 30 天，并估计最近的速度和会不会在重置前用完。界面上的预测曲线也用这个速度，见 `src/limits.ts` |
| `crates/cli` | 命令行程序：只读取保存的额度；打开项目时把编号交给主程序，由它检查和打开 |
| `remote.rs` | 在 WSL 或 SSH 上打开项目：生成在那边运行的脚本，账号文件夹在那边的 `~/.antigravity-agent/accounts`，启动前核对登录的邮箱，不复制登录 |
| `commits.rs` | 用用户自己的 git 读取项目最近的提交，只读，并关掉仓库配置里会启动其他程序的选项 |
| `usage.rs` | 按账号、对话、文件夹和模型统计对话记录里的 token；换账号时复制的对话只算一次。折算费用的单价在 `src/prices.ts` |
| `git.rs` | 账号自己的 Git 身份和 SSH 密钥 |
| `signin.rs`、`local.rs` | 两种登录方式 |
| `window.rs` | 主窗口、置顶小窗（`Mini.tsx`）和托盘面板（`Panel.tsx`）。Linux 的托盘图标不报告点击，所以只有菜单。主窗口收到托盘 60 秒后释放，再次打开时重建；正在登录或有弹出窗口时不释放 |
| `src/App.tsx`、`src/shell.ts` | 主窗口的外框：侧边栏、当前页面、消息和快捷键。状态来自后端的 `state` 事件，各页面用 `useShell` 读取 |
| `src/app.css` | 依次引入 `base.css`（整个窗口的基础样式）、`packages/ui` 的样式和 `parts.css`（各页面需要、组件库没有的样式）。颜色和字体只用 `--ui-` 开头的变量 |
| `src/pages/` | 每个页面一个文件，`Page` 类型列出所有页面 |
| `src/quota.ts`、`src/format.ts` | 额度高低的判断，以及 token 和费用的合计与显示，所有页面共用 |
