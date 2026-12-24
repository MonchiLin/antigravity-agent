# macOS 安装 / Installing on macOS

应用没有经过 Apple 签名，直接打开会被拦截。**先运行下面的命令，再打开应用。** 已经打开过并看到拦截提示时，先关掉提示。

The app isn't signed with Apple, so macOS blocks it. **Run the command below before you open the app.** If you already tried and see a warning, close it first.

## 下载安装 / From the download

把应用拖到“应用程序”后，在终端运行：

Move the app to Applications, then run this in Terminal:

```sh
xattr -dr com.apple.quarantine "/Applications/Antigravity Agent.app"
```

## Homebrew

```sh
brew tap monchilin/antigravity-agent https://github.com/MonchiLin/antigravity-agent
brew install --cask monchilin/antigravity-agent/antigravity-agent
xattr -dr com.apple.quarantine "/Applications/Antigravity Agent.app"
```

以后由应用自己更新，更新后不用再运行这条命令。`brew uninstall --cask antigravity-agent` 会保留账号数据，加上 `--zap` 才会把账号的登录和对话一起移到废纸篓。

The app updates itself, and an update doesn't need the command again. `brew uninstall --cask antigravity-agent` keeps the data of your accounts. With `--zap` their sign-ins and conversations go to the trash, too.
