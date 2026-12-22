# 每个账号使用独立目录

状态：已实现

## 问题

Antigravity 桌面 App 和 `agy` 把登录存在同一个系统凭据里，一台电脑同时只能用一个账号。工作和个人账号来回切换，容易在错误的账号下打开项目。

## 决定

给每个账号一个长期固定的用户目录，用官方客户端自带的文件存储开关把登录留在里面。账号之间互不影响，可以同时运行，用户原来的登录也不受影响。

目录必须固定。每次换新目录会产生新的 `installation_id`，其他工具的用户因此[反复被 Google 要求验证账号](https://github.com/jlcodes99/cockpit-tools/issues/3564)。

## 放弃的方案

- **替换系统凭据来切换账号**：同一时间仍只能用一个账号，还依赖官方未公开的存储格式。Antigravity 2.40 改了存储后，同类工具的[切换功能随即失效](https://github.com/lbjlaq/Antigravity-Manager/issues/4281)。
- **伪装成 SSH 环境来触发文件存储**：新版客户端[已不再认这种方式](https://github.com/pingdotgg/t3code/issues/41973)。

## 影响

- 登录以文件形式保存，保护弱于系统凭据。
- `AGY_CLI_FORCE_FILE_TOKEN_STORAGE` 没有官方文档，以后可能变化。桌面 App 打开前会检查是否支持。
- 用户目录变了，开发工具的配置需要逐项共享。
