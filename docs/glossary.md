# Words and languages

The words this project uses for its concepts, and how to write and translate texts. English is the source for all other languages.

## Terms

| English | 简体中文 | 繁體中文 | Meaning |
|---|---|---|---|
| account | 账号 | 帳號 | A Google account added to the app |
| project | 项目 | 專案 | A folder that is opened with an account |
| conversation | 对话 | 對話 | Not "chat", "session" or "talk" |
| task | 任务 | 任務 | What agy is working on after a message |
| message, first message | 消息、第一条消息 | 訊息、第一則訊息 | |
| quota | 额度 | 額度 | What an account may still use |
| usage | 用量 | 用量 | Tokens that were used |
| API cost | API 费用 | API 費用 | What the tokens would cost with an API key. Always say that it wasn't charged |
| reset | 重置 | 重設 | When a quota starts again |
| check (quota) | 查询 | 查詢 | |
| worktree | worktree | worktree | A Git worktree made by the app. Not "copy" |
| branch, commit, stash | 分支、提交、stash | 分支、提交、stash | |
| hide / unhide | 隐藏 / 取消隐藏 | 隱藏 / 取消隱藏 | For conversations. "Archived" only means archived in Antigravity |
| pause / resume | 暂停 / 恢复使用 | 暫停 / 恢復使用 | Done by the user, for an account |
| suspended | 停用 | 停用 | Done by Google, for an account |
| save space | 节省空间 | 節省空間 | Makes the files of a conversation smaller. The original can be restored |
| compact context | 压缩上下文 | 壓縮上下文 | agy replaces older messages with a summary |
| switch accounts | 切换账号 | 切換帳號 | A project moves to another account |
| sign in, sign-in, signed out | 登录、登录信息、已退出登录 | 登入、登入資訊、已登出 | "Sign-in" is the noun |
| notification | 通知 | 通知 | |
| tray, mini window | 托盘、置顶小窗 | 系統匣、置頂小視窗 | |
| command | 命令 | 命令 | |
| list | 列表 | 清單 | |
| recycle bin | 回收站 | 資源回收筒 | |

Keep these as they are in every language: Antigravity, agy, Skills, MCP, token, agent (for custom agents), Markdown, Git.

## Writing

- Say what happened first, then what the user can do.
- Buttons name the action, such as "Sign in again", not "OK".
- Before something is deleted, say what goes, what stays, and whether it can be undone.
- Use short, common words, and the names other programs use. Don't invent new ones.
- In English, use American spelling, sentence case and contractions, and put a comma before "and" in lists of three or more.
- In Chinese, put a space between Chinese and Latin letters or numbers, and use full-width punctuation. Traditional Chinese uses 「」 for quotation marks.
- Use `…`, not three dots. A button ends with it when it asks for more before anything happens.
- Never put sentences together from parts. The order of words differs between languages, so write a whole text with placeholders.

## Where the texts are

| Files | For |
|---|---|
| `apps/desktop/src/locales/*/*.json` | The window. Each language has a folder with a file for each part of the app |
| `crates/core/locales/*.json` | Notifications, the tray, and messages in terminals |
| `apps/vscode/package.nls*.json`, `apps/vscode/l10n/` | The VS Code extension |

In the window's folders, `common.json` has the texts used in several parts of the app, and `app.json` those of the overview, the sidebar, the command palette and the small windows. A text is in the same file in every language.

The command line is only in English.

A text that depends on a number `n` can have several forms, named as in [`Intl.PluralRules`](https://developer.mozilla.org/docs/Web/JavaScript/Reference/Global_Objects/Intl/PluralRules). This only works in the window's texts:

```json
"moreFiles": { "one": "{n} more file", "other": "{n} more files" }
```

## Adding a language

1. Copy the folder `apps/desktop/src/locales/en` and the file `crates/core/locales/en.json`, and translate them. You can leave texts out. English is shown instead.
2. List the language in `apps/desktop/src/locales.ts` and `crates/core/src/lang.rs`.
3. Add its words to the table above.
4. Run `npm run build`. It reports wrong placeholders and counts what isn't translated yet.
5. Look at every page in a 720×480 window. Long words can be cut off. Languages written from right to left aren't supported yet.
