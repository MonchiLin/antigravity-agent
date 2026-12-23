# 把账号同步到 T3 Code 和 Orca

状态：已否决，只能通过把登录文件交给第三方软件实现

## 提议

在本软件里登录一次，T3 Code 和 Orca 就能直接使用这些账号，不用再登录。

## 查到的情况

2026 年 12 月 23 日根据两者的文档核对，没有实际改动它们的数据：

- **T3 Code**：[每个 Google 账号要建一个 Antigravity 实例](https://t3.codes/docs/providers-antigravity)，并在 T3 Code 里单独登录。文档里没有导入登录或指定账号文件夹的方法。
- **Orca**：[保存多份登录，选中时写进系统里唯一的一份](https://github.com/stablyai/orca/blob/main/docs/site/content/docs/agents/antigravity-accounts.mdx)，不能让两个新会话使用不同账号。

## 否决原因

- 要做到“不用再登录”，只能把登录文件复制到它们的数据里。本项目规定登录只交给官方的 `agy` 和 Antigravity。
- [官方 FAQ](https://antigravity.google/docs/faq) 说明，用第三方软件访问 Antigravity 违反条款，账号可能被停用；个人套餐也不支持把 `agy` 包装进第三方编程工具。
- Orca 的做法会改动系统里原有的登录，与“不写系统凭据”冲突。

## 重新考虑的条件

它们提供指定账号文件夹的官方设置，并且 Google 明确允许这种用法。
