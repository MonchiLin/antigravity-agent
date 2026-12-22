# 架构

桌面程序由 Tauri（Rust）后端和 React 界面组成。后端保存账号和项目，启动官方客户端；界面只显示状态和发出操作。

## 数据位置

所有数据在系统的本地应用数据目录下，Windows 为 `%LOCALAPPDATA%\com.antigravity-agent.app`：

```
state.json                    账号、项目、设置和最近一次额度，不含登录信息
accounts/<账号 id>/           该账号的用户目录
  .gemini/antigravity-cli/    agy 的登录、设置和对话
  .gemini/                    桌面 App 的登录、设置和对话
  antigravity-app/            桌面 App 的窗口数据
```

## 账号隔离

启动 `agy` 或桌面 App 时，把 `HOME` 和 `USERPROFILE` 指向账号目录，并设置 `AGY_CLI_FORCE_FILE_TOKEN_STORAGE=true`。这个开关让登录保存在账号目录里，而不是所有账号共用的系统凭据。会改变登录、项目或服务地址的环境变量会先清除，清单在 `agy.rs` 的 `UNSET`。

桌面 App 另外使用 `--user-data-dir`。它按这个目录限制单个实例，所以重复打开同一账号只会唤起已有窗口。打开前会检查 App 自带的 `language_server` 是否支持上述开关，不支持就拒绝打开，避免误用系统里的登录。

开关存在不等于登录正确，所以打开 App 后还会核对账号（`hub.rs`）。App 把本地服务的地址写在账号自己的目录里，向它查询当前登录的邮箱，与账号不一致就警告，查不到就显示“未能核对”。返回内容不含登录凭据。

用户目录变了以后，Git 等工具找不到原来的配置。`share_dev_config` 用环境变量把 Git、npm、Cargo、Rustup、Go 和 Gradle 指回真实位置；`share_ssh` 在账号目录里建立到 `~/.ssh` 的链接。

`agy` 也做同样的检查，不支持就不登录、不查额度、不打开项目。每次使用前比对文件大小和修改时间，`agy` 更新后会重新检查。

Skills 和插件用 Antigravity 自己的 `skills.json`、`plugins.json` 共享（`share.rs`），里面登记用户原来的目录。不复制也不建链接，所以移除账号不会影响原来的文件，用户以后新增的内容也会自动出现。

MCP 没有这种登记方式，所以把选中的服务复制到账号自己的 `mcp_config.json`，密钥也一起复制，否则服务用不了。账号里已有的同名服务不会被替换。打开账号前会同步一次，用户换了密钥也能跟上。界面只拿到服务名称和类型，不拿到内容。

## 登录

- **登录 Google**（`signin.rs`）：运行 `agy login --no-browser`，取出链接交给用户，再把授权码传回 `agy`。一个链接只能用一次，失败后要重新开始。
- **使用本机登录**（`local.rs`）：按 `agy` 自己的查找顺序读取当前登录，原样写入账号目录，并沿用本机的 `installation_id`。
- **桌面 App**（`desktop.rs`）：它和 `agy` 的登录格式相同、文件名不同。首次打开时复制一份，之后由 App 自己维护；在本软件里重新登录会清掉这份，下次打开重新复制。

新账号的目录带有 `.pending-sign-in` 标记，确认登录成功后才去掉。带标记的目录会在失败、取消或下次启动时删除。

`agy` 的报错在 `agy.rs` 的 `classify` 里归类。显示给用户的详情会先去掉邮箱、链接参数和像凭据的内容，因为用户会把它贴到 issue 里。

## 额度

在账号目录里运行 `agy usage --json`。各账号依次查询，默认每 15 分钟一次。已退出登录、被停用或需要验证的账号不再自动查询。

## 移除账号

先给目录改名；仍有程序占用时改名会失败，此时什么都不删。随后删除 SSH 链接、登录文件和桌面 App 的窗口数据，其余内容移到回收站。

## 代码

| 文件 | 职责 |
|---|---|
| `store.rs` | 读写 `state.json`，每次改动后把完整状态发给界面和托盘 |
| `agy.rs` | 查找和运行 `agy`，把它的报错归类 |
| `accounts.rs` | 账号的增删改和额度刷新 |
| `launch.rs` | 在各系统的终端里打开项目 |
| `desktop.rs`、`hub.rs` | 打开桌面 App，核对它登录的账号 |
| `share.rs` | 共享 Skills、插件和 MCP 服务 |
| `signin.rs`、`local.rs` | 两种登录方式 |
| `src/App.tsx` | 主界面，状态来自后端的 `state` 事件 |
