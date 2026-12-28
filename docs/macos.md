# Installing on macOS / macOS 安装

[English](#english) | [中文](#中文)

## English

The app isn't signed with Apple, so macOS blocks it. **Run the command below before you open the app for the first time.** If you already tried and see a warning, close it first.

### From the download

Move the app to Applications, then run this in Terminal:

```sh
xattr -dr com.apple.quarantine "/Applications/Antigravity Agent.app"
```

### Homebrew

```sh
brew tap monchilin/antigravity-agent https://github.com/MonchiLin/antigravity-agent
brew install --cask monchilin/antigravity-agent/antigravity-agent
xattr -dr com.apple.quarantine "/Applications/Antigravity Agent.app"
```

The app updates itself, and you don't need to run the command again after an update.

`brew uninstall --cask antigravity-agent` keeps your account data. Adding `--zap` also moves the accounts' sign-ins and conversations to the Trash.

## 中文

应用没有经过 Apple 签名，直接打开会被拦截。**第一次打开前，先运行下面的命令。** 已经打开过并看到拦截提示时，先关掉提示。

### 下载安装

把应用拖到“应用程序”后，在终端运行：

```sh
xattr -dr com.apple.quarantine "/Applications/Antigravity Agent.app"
```

### 用 Homebrew 安装

```sh
brew tap monchilin/antigravity-agent https://github.com/MonchiLin/antigravity-agent
brew install --cask monchilin/antigravity-agent/antigravity-agent
xattr -dr com.apple.quarantine "/Applications/Antigravity Agent.app"
```

应用会自己更新，更新后不用再运行这条命令。

`brew uninstall --cask antigravity-agent` 会保留账号数据，加上 `--zap` 才会把账号的登录和对话一起移到废纸篓。
