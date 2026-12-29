# 同类软件对比

记录看过哪些软件、采用了什么、没采用什么，下次从[还没做的想法](#还没做的想法)接着研究。

内容来自它们的说明、更新记录和 issue，**没有逐个安装试用**。功能随时会变，日期是最后一次查看的时间。

## 看过的软件

| 软件 | 查看时间 | 擅长什么 |
|---|---|---|
| [cockpit-tools](https://github.com/jlcodes99/cockpit-tools) | 2026-12-29 | 管理多种 AI 编程工具的账号，切号规则细 |
| [Antigravity-Manager](https://github.com/lbjlaq/Antigravity-Manager) | 2026-12-24 | Antigravity 账号切换和反代 |
| [AntigravityManager](https://github.com/Draculabo/AntigravityManager) | 2026-12-29 | Antigravity 账号和额度，按重置周期查看额度和统计用量 |
| [antigravity-usage-monitor](https://github.com/yuhuan-dev/antigravity-usage-monitor) | 2026-12-29 | 生成速度、首字延迟、上下文构成和子代理的细分 |
| [GravityBox](https://github.com/Enzoo404/gravitybox) | 2026-12-29 | 在 Antigravity 窗口里显示用量，用量回顾 |
| [ZeroG](https://github.com/swttttt/ZeroG-AGY-Toolkit) | 2026-12-29 | 用量、任务、提示词模板和界面增强 |
| [quotanerf](https://github.com/Microck/quotanerf) | 2026-12-24 | 比较每 1% 额度能做多少事 |
| [CodexBar](https://github.com/steipete/CodexBar) | 2026-12-29 | 菜单栏查看几十种服务的额度，按速度预警 |
| [CC Switch](https://github.com/farion1231/cc-switch) | 2026-12-29 | 供应商、MCP、插件和规则的管理 |
| [CCManager](https://github.com/kbwo/ccmanager) | 2026-12-29 | 终端里的多会话、worktree 和快捷键配置 |
| [Grove](https://github.com/NathanDrake2406/grove) | 2026-12-29 | 比较同一仓库多个 worktree 的改动范围 |
| [Claude Squad](https://github.com/smtg-ai/claude-squad) | 2026-12-24 | 多个任务各用一个 worktree，查看改动 |
| [claude-code-viewer](https://github.com/d-kimuson/claude-code-viewer) | 2026-12-24 | 阅读对话记录，已停止维护 |
| [Orca](https://github.com/stablyai/orca)、[T3 Code](https://github.com/pingdotgg/t3code) | 2026-12-25 | 完整的 agent 工作台 |
| [ccusage](https://github.com/ryoppippi/ccusage) | 2026-12-24 | 命令行查看用量 |
| [Splitrail](https://github.com/Piebald-AI/splitrail#local-web-dashboard) | 2026-12-29 | 在本地用量面板上和上一段时间比较，只看了官方说明 |
| [Happy](https://github.com/slopus/happy) | 2026-12-24 | 用手机继续任务 |
| [Token Monitor](https://github.com/Javis603/token-monitor) | 2026-12-29 | 几十种工具的用量，多台设备同步，订阅是否回本 |
| [agy-powertools](https://github.com/WhiteBr1ck/agy-powertools) | 2026-12-29 | 给 Antigravity 界面加功能：速度、上下文、从某条回复分出新对话 |
| [Emdash](https://github.com/generalaction/emdash) | 2026-12-24 | 多个 agent 各用一个 worktree，接入 Linear 等任务来源 |
| [AntiGravity Switch](https://github.com/anglee0323/agy-switch) | 2026-12-29 | Antigravity 账号切换、额度折算成费用和 token，带终端界面 |
| [Antigravity Context Viewer](https://github.com/elvisc06/antigravity-context-viewer) | 2026-12-25 | 在 Antigravity 窗口里显示上下文、额度和用量 |
| [Antigravity Panel](https://github.com/n2ns/antigravity-panel) | 2026-12-29 | 编辑器扩展：额度、上下文、清理缓存 |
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

2026 年 12 月 29 日对照了 2.4.0 的发版代码，编号对应[长期改造清单](roadmap.md#长期改造清单)。第一轮的 01–20 来自 5 款直接竞品和 9 款专项参考。下面两张表的第三列来自各项目的公开说明，最后一列是本项目可以做的改进。

### 直接竞品

这五款工具都能管理 Antigravity 账号和查看额度。只参考能保留独立登录、不中断已有任务的做法。

| 编号 | 软件 | 对方提供什么 | 本项目还可以做什么 |
|---|---|---|---|
| 04 | [AntigravityManager](https://github.com/Draculabo/AntigravityManager) | 能从出错的操作生成诊断信息，报告可以先审阅再提交。[诊断和反馈](https://github.com/Draculabo/AntigravityManager#features)。 | 已有通用诊断信息和更新重试。把更新失败的具体步骤带入可预览的报告。 |
| 05、19 | [AntiGravity Switch](https://github.com/anglee0323/agy-switch) | 可以选择快捷看板上的模型组，终端也有交互式看板。[4.10.20 把数据不全的账号单独列为未知](https://github.com/anglee0323/agy-switch/releases/tag/v4.10.20)。 | 账号页可以按模型组临时排序，项目的账号选择器仍用所有可见额度中的最低值。把选择移到项目中。终端只读本机数据。 |
| 07 | [GravityBox](https://github.com/Enzoo404/gravitybox) | 隐藏敏感信息的选择也会影响提醒、SSH 主机名和导出的请求记录。 | 已有隐藏邮箱和路径用户名的功能。给账号和项目使用一致的化名，覆盖分享时会看到的通知和导出内容。 |
| 08 | [Cockpit Tools](https://github.com/jlcodes99/cockpit-tools) | 能按页面固定、收起和排列常用操作。[1.7.1 更新记录](https://github.com/jlcodes99/cockpit-tools/releases/tag/v1.7.1)。 | 概览板块可以重排。项目行的常用操作也可让用户选择。 |
| 11、16 | [ZeroG](https://github.com/swttttt/ZeroG-AGY-Toolkit) | 有多账号管理、带变量的项目模板、上下文增长曲线和启动失败回滚。 | 已能保存开场白、查看最后一次回答的上下文。补变量和历史变化，保留独立窗口。 |

### 专项参考

下面有编辑器扩展、监控工具和任务插件。只比较表里提到的功能。两个名字相近的 Usage Monitor 由不同作者维护。

| 编号 | 软件 | 对方提供什么 | 本项目还可以做什么 |
|---|---|---|---|
| 01 | [ag-usage](https://github.com/crsxmilitaru/ag-usage) | 按日展示接下来的每周额度重置时间。 | 已有各账号的重置时间和最先恢复的账号。把分散的时间按天排到一起，涵盖两个周期。 |
| 02、06 | [Antigravity Usage Monitor（VS Code）](https://github.com/nathanielfaborada/antigravity-usage-monitor) | 按剩余时间平分每周额度，能给下一次重置单独设提醒或推迟提醒。 | 已有匀速参考线、耗尽预测和低额度通知。增加每天可用的参考值，以及指定一次重置的提醒。 |
| 03、17 | [Agy Powertools](https://github.com/WhiteBr1ck/agy-powertools) | 后台对话完成后在标题栏显示未读数，费用支持多种货币。 | 任务页仅保留本次运行中最近结束的 20 项。增加跨重启的未读标记。费用显示也可从美元、人民币扩展到其他币种，早前还参考了 Token Monitor。 |
| 09、10 | [AGY Cockpit](https://github.com/subamanis/agy-cockpit) | 对照对话和 Git 记录找出后来的提交，可以编辑交接内容后再开新对话。 | 已有项目时间线、对话导出和附带消息打开项目。把比较范围缩到一次对话，交接内容从用户勾选的记录整理。 |
| 12 | [Antigravity Pulse](https://github.com/yangyu2004/antigravity-pulse) | 待办事项可以排期，并能跳回相关对话。 | 概览已列出要确认的任务。再让用户把消息记成待办，到期点开原文。 |
| 13 | [AntigravityUsageTracker](https://github.com/ygreq/AntigravityUsageTracker) | 把不同周期的起点对齐，再比较消耗曲线。 | 已有按日期对比的 token 用量。对齐重置时间后，可以比较两周用到第三天时还剩多少额度。 |
| 14、15 | [antigravity-usage-monitor（yuhuan-dev）](https://github.com/yuhuan-dev/antigravity-usage-monitor) | 可以按首字等待过长或缓存命中率偏低筛选记录，终端支持持续显示用量。 | 已有按模型统计的平均速度和缓存命中率。继续按时段或单次回答查原因。 |
| 18 | [Antigravity Multi-Account Cockpit](https://github.com/at2008/antigravity-cockpit) | 在编辑器状态栏并排显示两个周期，模型组可以改简称。 | 扩展已在悬停时显示明细。让两个周期的余量直接出现在状态栏。 |
| 20 | [Antigravity Quota Bar](https://github.com/ONOjas05/antigravity-quota-bar) | Windows 小组件会在全屏时隐藏，展开后能看近七天的走势。 | 已有置顶小窗。演示或看视频时自动收起，退出全屏后恢复。 |

### 第二轮调研

同日又看了相关项目的功能说明和用户反馈，补充 21–32。这里有 5 项参考已有功能，7 项源于用户提议或遇到的问题。后者只说明有人遇到过这个需求，是否已解决以原项目为准。最后一列是对照本项目代码后提出的方案。

| 编号 | 原始出处 | 依据 | 对方的做法或遇到的问题 | 本项目还可以做什么 |
|---|---|---|---|---|
| 21 | [CC Switch #6276](https://github.com/farion1231/cc-switch/issues/6276) | 专项参考 · 用户提议 | 用户希望恢复前看清对本机偏好设置的影响，并能保留当前设置。 | 已按名称和路径跳过重复项。预览应同时列出会改变的设置，并允许保留本机偏好。 |
| 22 | [AntiGravity Switch](https://github.com/anglee0323/agy-switch) | 直接竞品 · 已有功能 | 可设置切换时机、候选账号及排列顺序。 | 已有一套按额度挑选和排除账号的规则。沿用原规则演示结果，不增加轮换策略。 |
| 23 | [Cockpit Tools #4125](https://github.com/jlcodes99/cockpit-tools/issues/4125) | 直接竞品 · 用户反馈 | 用户反馈切换本机账号后，VS Code 的 Remote-SSH 端仍显示旧账号。 | 已有远端启动时的账号检查。把检查提前到项目页，说明远端的实际状态。 |
| 24 | [GravityBox](https://github.com/Enzoo404/gravitybox) | 直接竞品 · 已有功能 | 清理指定缓存时优先移到系统废纸篓或回收站，并提供备用撤销方式。 | 借鉴可撤回的操作。终端对话仍交给 `agy` 清理，因此把撤回安排在真正删除之前。 |
| 25 | [Agy Powertools #857](https://github.com/WhiteBr1ck/agy-powertools/issues/857) | 专项参考 · 用户反馈 | 用户发现扣额延迟时，按当周记录折算的可用量偏高。 | 已有按消耗加权的估算。列出有效记录和历史折算范围，避免把一个估算值当成确定余量。 |
| 26 | [antigravity-usage-monitor #210](https://github.com/yuhuan-dev/antigravity-usage-monitor/issues/210) | 专项参考 · 用户提议 | 用户希望统计 Orca 在多个独立目录中保存的对话。 | 已能统计这些目录。把合并开关拆开，说明哪些记录被读取、跳过或无法访问。 |
| 27 | [Token Monitor #2370](https://github.com/Javis603/token-monitor/issues/2370) | 专项参考 · 用户反馈 | 用户发现部分 Hub 对话能查到用量，却没出现在对应项目下。 | 项目统计依赖目录。先验证能否读取稳定的项目编号，无法确认的允许在本地补选项目。 |
| 28 | [CodexBar #5933](https://github.com/steipete/CodexBar/issues/5933) | 专项参考 · 用户提议 | 用户希望从命令行保存桌面端已有的用量分享图。 | 桌面端已有用量图。给命令行增加同口径的图片输出，保留原 JSON 格式。 |
| 29 | [Grove](https://github.com/NathanDrake2406/grove) | 专项参考 · 已有功能 | 按共同起点比较不同 worktree 的改动，区分文件和行段重叠。 | 已有逐个查看改动的功能。再比较两个 worktree，先列出都改过的文件，再标出重叠行。 |
| 30 | [ZeroG](https://github.com/swttttt/ZeroG-AGY-Toolkit) | 直接竞品 · 已有功能 | 能提醒用户流式回复长时间没有输出。 | 在独立任务页利用可读到的活动时间提醒用户，不接入官方客户端的界面。 |
| 31 | [Agy Powertools #852](https://github.com/WhiteBr1ck/agy-powertools/issues/852) | 专项参考 · 用户提议 | 有人希望切回对话时，可以直接看到离开后新增的消息。 | 在本软件的对话阅读页保留位置，让用户选择跳到新增部分或最新一条。 |
| 32 | [CCManager](https://github.com/kbwo/ccmanager#customizing-shortcuts) | 专项参考 · 已有功能 | 可在配置界面自定义常用操作的快捷键。 | 已有全局呼出键设置。进一步支持应用内按键和冲突提示。 |

### 还需要先确认什么

- Ghostty 来自 CodexBar 和 Emdash 用户的提议。不同终端接收启动命令的方式不同。CC Switch 用户遇到过只打开空窗口的情况，先在 Mac 上[验证项目和账号是否正确](roadmap.md#需要账号或设备的任务)。
- ZeroG 和 [Agy Powertools](https://github.com/WhiteBr1ck/agy-powertools) 提到更新后启动异常时回滚。本项目分平台安装，旧版能否读取新版保存的账号和项目也要先确认。近期先改善更新失败报告。
- 重置时间表取自本机已有的额度记录。ag-usage 还提供全局日历，这里只用每个账号实际返回的时间。
