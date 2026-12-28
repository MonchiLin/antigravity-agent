# 同类软件对比

记录看过哪些软件、采用了什么、没采用什么，下次从[还没做的想法](#还没做的想法)接着研究。

内容来自它们的说明、更新记录和 issue，**没有逐个安装试用**。功能随时会变，日期是最后一次查看的时间。

## 看过的软件

| 软件 | 查看时间 | 擅长什么 |
|---|---|---|
| [cockpit-tools](https://github.com/jlcodes99/cockpit-tools) | 2026-12-25 | 管理多种 AI 编程工具的账号，切号规则细 |
| [Antigravity-Manager](https://github.com/lbjlaq/Antigravity-Manager) | 2026-12-24 | Antigravity 账号切换和反代 |
| [AntigravityManager](https://github.com/Draculabo/AntigravityManager) | 2026-12-29 | Antigravity 账号和额度，按重置周期查看额度和统计用量 |
| [antigravity-usage-monitor](https://github.com/yuhuan-dev/antigravity-usage-monitor) | 2026-12-25 | 生成速度、首字延迟、上下文构成和子代理的细分 |
| [GravityBox](https://github.com/Enzoo404/gravitybox) | 2026-12-24 | 在 Antigravity 窗口里显示用量，用量回顾 |
| [ZeroG](https://github.com/swttttt/ZeroG-AGY-Toolkit) | 2026-12-24 | 用量、任务、提示词模板和界面增强 |
| [quotanerf](https://github.com/Microck/quotanerf) | 2026-12-24 | 比较每 1% 额度能做多少事 |
| [CodexBar](https://github.com/steipete/CodexBar) | 2026-12-25 | 菜单栏查看几十种服务的额度，按速度预警 |
| [CC Switch](https://github.com/farion1231/cc-switch) | 2026-12-25 | 供应商、MCP、插件和规则的管理 |
| [CCManager](https://github.com/kbwo/ccmanager) | 2026-12-24 | 终端里的多会话和 worktree |
| [Claude Squad](https://github.com/smtg-ai/claude-squad) | 2026-12-24 | 多个任务各用一个 worktree，查看改动 |
| [claude-code-viewer](https://github.com/d-kimuson/claude-code-viewer) | 2026-12-24 | 阅读对话记录，已停止维护 |
| [Orca](https://github.com/stablyai/orca)、[T3 Code](https://github.com/pingdotgg/t3code) | 2026-12-25 | 完整的 agent 工作台 |
| [ccusage](https://github.com/ryoppippi/ccusage) | 2026-12-24 | 命令行查看用量 |
| [Splitrail](https://github.com/Piebald-AI/splitrail#local-web-dashboard) | 2026-12-29 | 在本地用量面板上和上一段时间比较，只看了官方说明 |
| [Happy](https://github.com/slopus/happy) | 2026-12-24 | 用手机继续任务 |
| [Token Monitor](https://github.com/Javis603/token-monitor) | 2026-12-25 | 几十种工具的用量，多台设备同步，订阅是否回本 |
| [agy-powertools](https://github.com/WhiteBr1ck/agy-powertools) | 2026-12-29 | 给 Antigravity 界面加功能：速度、上下文、从某条回复分出新对话 |
| [Emdash](https://github.com/generalaction/emdash) | 2026-12-24 | 多个 agent 各用一个 worktree，接入 Linear 等任务来源 |
| [AntiGravity Switch](https://github.com/anglee0323/agy-switch) | 2026-12-29 | Antigravity 账号切换、额度折算成费用和 token，带终端界面 |
| [Antigravity Context Viewer](https://github.com/elvisc06/antigravity-context-viewer) | 2026-12-25 | 在 Antigravity 窗口里显示上下文、额度和用量 |
| [Antigravity Panel](https://github.com/n2ns/antigravity-panel) | 2026-12-25 | 编辑器扩展：额度、上下文、清理缓存 |
| [usage](https://github.com/aqua5230/usage)、[Quosparr](https://github.com/Licoy/Quosparr)、[ClaudeBar](https://github.com/tddworks/ClaudeBar)、[Pulse](https://github.com/qunqin24/Pulse)、[cc-bar](https://github.com/nanvon/cc-bar)、[codenotch](https://github.com/vinzdg/codenotch)、[onWatch](https://github.com/onllm-dev/onWatch) | 2026-12-25 | 菜单栏或托盘里查看多种工具的额度，只看了说明和最近的更新 |
| [Agent HUD](https://github.com/jazzenchen/agent-hud-open)、[Coucou](https://github.com/Louis-CFM/coucou)、[QuotaView](https://github.com/Duoasa/QuotaView) | 2026-12-25 | 在桌面一角和手机上看任务、处理确认，只看了说明和最近的更新 |
| [agy-family](https://github.com/xy-tuoren/agy-family) | 2026-12-25 | 家庭组里每个人用了多少额度 |
| [Quotio](https://github.com/nguyenphutrong/quotio) | 2026-12-24 | macOS 菜单栏查看额度，管理本地反代 |
| [Supacode](https://github.com/supabitapp/supacode)、[agent-manager](https://github.com/wainmann/agent-manager)、[agentbox](https://github.com/savannahfeder/agentbox) | 2026-12-24 | 每个任务一个 worktree，只看了 issue |

## 采用的功能

“参考”只表示想法来自哪里，代码都是自己写的。

| 功能 | 参考 | issue |
|---|---|---|
| 按消耗速度提前提醒、每周额度用完时标明 5 小时额度不可用 | CodexBar | #302、#294 |
| 账号出问题时通知、自己设置提醒的百分比、菜单栏显示额度 | CodexBar | #300、#316、#318 |
| 按小时和自选日期看用量、按对话统计 | cockpit-tools、AntigravityManager | #304、#324 |
| 添加、修改和移除 MCP 服务与插件，编辑规则 | CC Switch、T3 Code | #306、#307、#332、#360 |
| 查看每一步改了什么、提交和未提交的改动 | CC Switch、Claude Squad | #310、#314 |
| worktree，以及带上 `.env` 等被忽略的文件 | Claude Squad、CCManager | #341、#352、#358 |
| 打开项目时写第一句话 | Claude Squad | #322 |
| 命令行查看用量和任务 | ccusage | #330 |
| 复制对话里的代码 | claude-code-viewer | #350 |
| 重启后重新打开对话 | CCManager | #367 |
| 自己定什么时候压缩上下文 | Orca 用户的提议 | #387 |
| 置顶、隐藏对话和给对话加标签，保存第一句话 | ZeroG | #369、#381、#385、#375 |
| 每 1% 额度能做多少事 | quotanerf、GravityBox | #371 |
| 用本机记录估算每周剩余额度还能用多少 token | AntiGravity Switch | #561 |
| 子代理的用量算进启动它的对话、上下文里有什么 | antigravity-usage-monitor | #373、#379 |
| 各模型的首字等待和速度 | antigravity-usage-monitor | #391 |
| 把一段时间的用量生成图片 | GravityBox | #393 |
| 每个问题用了多少 token | antigravity-usage-monitor、Token Monitor | #395 |
| 一次移除多个 worktree | Vibe Kanban 用户的提议 | #424 |
| 从已有的分支建 worktree | Supacode、CCManager、Orca 用户的提议 | #462 |
| 继续对话时沿用原来的模型 | `agy` 用户的提议 | #428 |
| 规则太长、`agy` 读不完时提醒 | `agy` 用户的提议 | #434 |
| Orchestrator 的费用 | CC Switch、antigravity-usage-monitor | #435 |
| 每个问题改了哪些文件 | Emdash 用户的提议 | #418 |
| 桌面 App 的对话在终端里继续 | `agy` 用户的提议 | #414 |
| 每周额度和匀速使用比较 | ZeroG、agy-powertools | #412 |
| 自行选择概览显示哪些内容、按什么顺序显示 | AntiGravity Switch | #563 |
| 任务出错停止时说明原因 | Multica 用户的提议 | #406 |
| 在项目和 worktree 里打开终端 | CCManager 用户的提议 | #402 |
| 订阅费用和用量比较 | Token Monitor、cockpit-tools 用户的提议 | #400 |
| 移除账号后保留用量 | cockpit-tools 用户的提议、Token Monitor | #397 |
| 本周额度用在了哪里 | agy-powertools、antigravity-usage-monitor | #472 |
| 断网时不误报“已退出登录” | antigravity-usage-monitor 用户的反馈 | #460 |
| 添加账号时就能填代理 | cockpit-tools 用户的反馈 | #464 |
| 额度都用完时，按恢复时间排列账号 | 本软件用户的提议（#38） | #466 |
| 用 PowerShell 7 打开终端 | CC Switch、Orca 用户的提议 | #471 |
| 任务运行时不让电脑睡眠 | T3 Code 用户的提议、Orca | #470 |
| worktree 移除后还能继续里面的对话 | `agy` 用户的反馈 | #507 |
| 说明哪些规则因为总量太大没有生效 | `agy` 用户的反馈 | #508 |
| 没在用的账号少查额度 | AntiGravity Switch、`agy` 官方支持的答复 | #509 |
| 和前一段相同天数的用量比较，展开查看输入、缓存输入和输出各差多少 | Splitrail | #557 |
| 临时按某组模型、5 小时或每周额度排列账号 | AntigravityManager | #559 |

用量页的“按模型”本来就按推理强度分开，因为 `agy` 把强度写在模型名里（如 `gemini-4-neon-high`），所以 GravityBox 的“按强度统计”不用另做。

从一个对话分出新对话时，`agy` 1.6.4 的 ACP 接口只记录分出之后的回答，网页界面会把之前的记录也复制过去，复制的部分不重复计算（#516）。没有试终端里的 `/fork`。

付费 Pro 的 Gemini 4 Argon 曾经有单独的每周额度，AntiGravity Switch 为此单独显示一份。Argon 已在 2026-12-01 从个人套餐下线，也没有找到现在还有单独额度的依据，所以没有另外处理。`agy` 返回新的额度组时，这里会直接显示出来。

`agy` 1.5.17 到 1.5.22 有个问题：另一个 `agy` 一启动，就会接管正在运行的对话。本软件会在后台运行 `agy` 查额度，所以用本地的假模型服务测了 1.5.28、1.6.3 和 1.6.4：任务运行中、后台命令运行中和终端被强行关闭后，运行 `usage`、`models` 等命令都没有影响原来的对话。支持的最低版本就是 1.5.28。

## 没采用的功能

| 功能 | 哪些软件有 | 原因 |
|---|---|---|
| 反代、账号池 | Antigravity-Manager、cockpit-tools | [违反条款，账号会被停用](notes/rejected/2026-12-22-proxy-and-account-pool.md) |
| 定时唤醒来刷新额度周期 | cockpit-tools | 自动发送请求会给账号带来风险 |
| 往 Antigravity 窗口里加内容、翻译它的界面 | antigravity-usage-monitor、GravityBox、ZeroG | 要打开调试端口，官方更新后也容易失效 |
| 导入导出登录、同步登录到其他软件或电脑 | cockpit-tools、GravityBox、ZeroG | 登录容易泄露，[详细原因](notes/rejected/2026-12-23-accounts-in-other-tools.md) |
| 内置聊天窗口 | T3 Code、Orca | 官方不支持个人套餐把 `agy` 包装进第三方应用 |
| 上传用量，和别人比较 | quotanerf | 这个软件不发送用户的数据 |
| 从网上读取额度重置的公告 | AntigravityManager 用户的提议 | 要依赖一个不是官方的网站 |
| 缓存快过期时自动压缩对话 | antigravity-usage-monitor | 用户没有操作时发送请求，还会用掉额度 |
| 从某条回复分出新对话 | agy-powertools | `agy` 1.6.4 只能在对话里用 `/fork`，命令行没有对应的参数，直接改它的数据库可能损坏对话 |
| 创建 worktree 后自动运行命令 | CCManager | 仓库里的配置能让电脑运行任意命令，需要先想好怎么确认 |
| 额度和时间赛跑的动画 | Token Monitor 用户的提议 | 额度曲线里已经有匀速线，也写了比匀速多还是少 |
| 登录前查看出口 IP 和地区 | cockpit-tools 用户的提议 | 要把请求发给第三方网站。健康检查会说明代理有没有响应 |
| 把通知发到手机、飞书或 Telegram | ClaudeBar、Agent HUD | 要经过第三方服务或自己的服务器。官方的远程控制网页能在手机上收到通知，项目选项里可以打开 |
| 默认不自动查额度 | AntiGravity Switch | 会看不到最新的额度，通知和自动切换账号也会失效。改为少查没在用的账号，设置里也可以关掉 |
| 在本软件里处理 `agy` 的确认 | Agent HUD、Coucou | 只能调用 `agy` 的内部接口，官方明确不允许 |
| 家庭组成员之间汇总用量、超额时拦截请求 | agy-family | 要上传用量，还要改动 `agy` 的请求 |

## 还没做的想法

按大致的价值排列。开始做之前先建 issue。

- **在 Ghostty 等终端里打开**：macOS 上现在只有“终端”和 iTerm（CodexBar、Emdash 用户的提议）。每种终端接收命令的方式不同，CC Switch 用户就遇到过只打开空白窗口，所以要先有办法逐个实测。
- **什么时间慢**：按一天中的时间比较首字等待（antigravity-usage-monitor）。要先有足够多带时间的回答。
- **别的语言的货币**：现在只有美元和人民币（Token Monitor、agy-powertools）。
