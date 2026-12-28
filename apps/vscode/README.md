# Antigravity Agent for VS Code

Shows the quota of your accounts in [Antigravity Agent](https://github.com/MonchiLin/antigravity-agent) and opens folders with the right one. Works in VS Code and editors based on it.

- **Status bar**: shows which account the open folder uses and how much it has left. Turns yellow below 25%, or when the account needs attention.
- **Show Accounts and Quota**: lists the quota of all accounts. Choose one to use it for the open folder.
- **Open Folder in agy**: opens the folder in a terminal, with its account.

Requires Antigravity Agent 2.0 or later on the same computer. The extension only runs the app's `antigravity-agent-cli`. It has no access to sign-ins and doesn't go online. The numbers come from the app's last check.

---

显示你在 [Antigravity Agent](https://github.com/MonchiLin/antigravity-agent) 里各个账号的额度，并用正确的账号打开文件夹。

- **状态栏**：当前文件夹使用的账号和剩余额度，低于 25% 或账号需要处理时变黄。
- **查看账号和额度**：列出全部账号的额度，选择一个就用于当前文件夹。
- **用 agy 打开文件夹**：在终端里用这个文件夹的账号打开。

需要在同一台电脑上安装 Antigravity Agent 2.0 或更高版本。扩展只运行它的 `antigravity-agent-cli`，接触不到登录信息，也不联网。显示的是软件上次查询的结果。
