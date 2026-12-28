# 命令行

[English](command-line.md) | 简体中文

软件自带 `antigravity-agent-cli`，可以在脚本或状态栏里使用。它只读取本软件保存的数据和本机的对话记录，不联网，也不输出登录信息。

## 位置

| 系统 | 路径 |
|---|---|
| Windows | `%LOCALAPPDATA%\Antigravity Agent\antigravity-agent-cli.exe` |
| macOS | `/Applications/Antigravity Agent.app/Contents/MacOS/antigravity-agent-cli` |
| Linux（deb） | `/usr/bin/antigravity-agent-cli` |

在 Windows 和 macOS 上不会自动加入 `PATH`。常用的话，自己加入 `PATH` 或建一个别名。AppImage 里的命令不能直接使用。

## 查看额度

```sh
antigravity-agent-cli quota
antigravity-agent-cli quota --json
```

显示的是本软件上次查询的结果，不会重新查询，所以软件没有运行时数据可能较旧。设置里隐藏的模型不会列出。默认不输出邮箱，需要时加 `--emails`。

JSON 的格式：

```json
{
  "version": 1,
  "accounts": [
    {
      "id": "b01f4f0e-0000-4000-8000-000000000000",
      "name": "工作",
      "plan": "Google AI Pro",
      "paused": false,
      "problem": null,
      "checkedAt": 1797998796,
      "limits": [
        {
          "models": "Gemini Models",
          "window": "weekly",
          "remaining": 0.79,
          "resetsAt": "2026-12-29T07:59:02Z",
          "runsOutAt": null,
          "weekUsedUp": false
        }
      ]
    }
  ]
}
```

- 账号改名后 `id` 不变，可以用来区分重名的账号。
- `remaining` 从 0 到 1；上次查询后已经重置的是 `null`。
- `checkedAt` 和 `runsOutAt` 是 1970 年以来的秒数。`runsOutAt` 是按最近速度估计的用完时间，能撑到重置时是 `null`。
- 同一组模型的每周额度用完时，5 小时额度的 `weekUsedUp` 是 `true`，这时不管 `remaining` 是多少都用不了。
- `problem` 是上次查询失败的原因，例如 `signed_out`。`wrong_account` 表示 `agy` 登录的是另一个 Google 账号，这时的额度是换登录之前查到的。
- 以后可能增加字段。已有字段的含义改变时，`version` 会加一。

## 查看用量

```sh
antigravity-agent-cli usage
antigravity-agent-cli usage 7
antigravity-agent-cli usage 30 --json
```

不写天数时是今天，`7` 是包含今天在内的最近 7 天。数字来自这台电脑上的对话记录，和软件里的用量页相同，费用按 API 价格折算，单位是美元。遇到夏令时换钟的日期，一天的起点可能相差一小时。

JSON 里的 `total` 是合计，`lines` 按账号和模型分开，每项都有：

- `input`、`cached`、`output`：token 数，`input` 不含缓存部分。
- `cost`：折算的费用，没有已知价格时是 `null`。`partly` 为 `true` 表示其中有的模型不知道价格，费用偏低。
- `lines` 里还有 `account`、`accountId` 和 `model`。账号已移除时 `account` 是 `null`。

## 查看任务

```sh
antigravity-agent-cli tasks
antigravity-agent-cli tasks --json
```

列出 `agy` 正在做的事，等你确认的排在前面，软件没有运行时也能用。已结束的不列出。JSON 里 `waiting` 表示在等你，`place` 是 `terminal` 或 `app`，`since` 是你提出要求的时间（1970 年以来的秒数）。

## 文件夹使用的账号

```sh
antigravity-agent-cli project .
antigravity-agent-cli project . --json
antigravity-agent-cli use 工作 .
```

`project` 显示这个文件夹使用的账号。`--json` 输出 `name`（项目名）和 `accountId`，不是项目时都是 `null`。

`use` 让软件更换这个文件夹使用的账号，可以写账号的名称或 `id`；文件夹还不是项目时会先添加。

## 打开项目

```sh
antigravity-agent-cli open .
antigravity-agent-cli open 项目名称
```

用项目的账号在终端里打开它，和在软件里点“打开”一样。项目要先在软件里添加并选好账号。软件没有运行时会启动，只留在托盘。

命令只负责交给软件，成功交出就返回 0；之后打不开时，由软件的窗口说明原因。`use` 和 `open` 不能在账号的终端里使用，因为那里的用户文件夹是账号自己的。
