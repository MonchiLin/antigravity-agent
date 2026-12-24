# 同类软件对比

记录看过哪些软件、采用了什么、没采用什么，下次从[还没做的想法](#还没做的想法)接着研究。

内容来自它们的说明、更新记录和 issue，**没有逐个安装试用**。功能随时会变，日期是最后一次查看的时间。

## 看过的软件

| 软件 | 查看时间 | 擅长什么 |
|---|---|---|
| [cockpit-tools](https://github.com/jlcodes99/cockpit-tools) | 2026-12-24 | 管理多种 AI 编程工具的账号，切号规则细 |
| [Antigravity-Manager](https://github.com/lbjlaq/Antigravity-Manager) | 2026-12-24 | Antigravity 账号切换和反代 |
| [AntigravityManager](https://github.com/Draculabo/AntigravityManager) | 2026-12-24 | Antigravity 账号和额度，按重置周期统计用量 |
| [antigravity-usage-monitor](https://github.com/yuhuan-dev/antigravity-usage-monitor) | 2026-12-24 | 生成速度、首字延迟、上下文构成和子代理的细分 |
| [GravityBox](https://github.com/Enzoo404/gravitybox) | 2026-12-24 | 在 Antigravity 窗口里显示用量，用量回顾 |
| [ZeroG](https://github.com/swttttt/ZeroG-AGY-Toolkit) | 2026-12-24 | 用量、任务、提示词模板和界面增强 |
| [quotanerf](https://github.com/Microck/quotanerf) | 2026-12-24 | 比较每 1% 额度能做多少事 |
| [CodexBar](https://github.com/steipete/CodexBar) | 2026-12-24 | 菜单栏查看几十种服务的额度，按速度预警 |
| [CC Switch](https://github.com/farion1231/cc-switch) | 2026-12-24 | 供应商、MCP、插件和规则的管理 |
| [CCManager](https://github.com/kbwo/ccmanager) | 2026-12-24 | 终端里的多会话和 worktree |
| [Claude Squad](https://github.com/smtg-ai/claude-squad) | 2026-12-24 | 多个任务各用一个 worktree，查看改动 |
| [claude-code-viewer](https://github.com/d-kimuson/claude-code-viewer) | 2026-12-24 | 阅读对话记录，已停止维护 |
| [Orca](https://github.com/stablyai/orca)、[T3 Code](https://github.com/pingdotgg/t3code) | 2026-12-24 | 完整的 agent 工作台 |
| [ccusage](https://github.com/ryoppippi/ccusage) | 2026-12-24 | 命令行查看用量 |
| [Happy](https://github.com/slopus/happy) | 2026-12-24 | 用手机继续任务 |

## 采用的功能

“参考”只表示想法来自哪里，代码都是自己写的。

| 功能 | 参考 | issue |
|---|---|---|
| 按消耗速度提前提醒、每周额度用完时标明 5 小时额度不可用 | CodexBar | #302、#294 |
| 账号出问题时通知、自己设置提醒的百分比、菜单栏显示额度 | CodexBar | #300、#316、#318 |
| 按小时和自选日期看用量、按对话统计 | cockpit-tools、AntigravityManager | #304、#324 |
| 添加、修改和移除 MCP 服务与插件，编辑规则 | CC Switch、T3 Code | #306、#307、#332、#360 |
| 查看每一步改了什么、提交和未提交的改动 | CC Switch、Claude Squad | #310、#314 |
| 工作副本，以及带上 `.env` 等被忽略的文件 | Claude Squad、CCManager | #341、#352、#358 |
| 打开项目时写第一句话 | Claude Squad | #322 |
| 命令行查看用量和任务 | ccusage | #330 |
| 复制对话里的代码 | claude-code-viewer | #350 |
| 重启后重新打开对话 | CCManager | #367 |
| 置顶对话、保存第一句话 | ZeroG | #369、#375 |
| 每 1% 额度能做多少事 | quotanerf、GravityBox | #371 |
| 子代理的用量算进启动它的对话 | antigravity-usage-monitor | #373 |

## 没采用的功能

| 功能 | 哪些软件有 | 原因 |
|---|---|---|
| 反代、账号池 | Antigravity-Manager、cockpit-tools | [违反条款，账号会被停用](notes/rejected/2026-12-22-proxy-and-account-pool.md) |
| 定时唤醒来刷新额度周期 | cockpit-tools | 自动发送请求会给账号带来风险 |
| 往 Antigravity 窗口里加内容、翻译它的界面 | antigravity-usage-monitor、GravityBox、ZeroG | 要打开调试端口，官方更新后也容易失效 |
| 导入导出登录、同步登录到其他软件或电脑 | cockpit-tools、GravityBox、ZeroG | 登录容易泄露，[详细原因](notes/rejected/2026-12-23-accounts-in-other-tools.md) |
| 内置聊天窗口 | T3 Code、Orca | 官方不支持个人套餐把 `agy` 包装进第三方应用 |
| 上传用量，和别人比较 | quotanerf | 这个软件不发送用户的数据 |
| 创建 worktree 后自动运行命令 | CCManager | 仓库里的配置能让电脑运行任意命令，需要先想好怎么确认 |

## 还没做的想法

按大致的价值排列。开始做之前先建 issue。

- **上下文构成**：对话、工具结果和规则各占多少上下文，帮助判断什么时候该开新对话（antigravity-usage-monitor）。要先确认对话数据库里有没有这些数字。
- **按推理强度看用量**：同一个模型的高、中、低强度各用了多少（GravityBox）。
- **给对话加标签**，或从列表里收起不再需要的对话（ZeroG）。
- **用量回顾**：一段时间里用得最多的模型、项目和时间段，可以存成图片（GravityBox）。
- **生成速度和首字延迟**：需要精确到毫秒的时间，还没确认对话记录里有没有。
