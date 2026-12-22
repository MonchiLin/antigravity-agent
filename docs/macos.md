# macOS 安装 / Installing on macOS

应用没有经过 Apple 签名，首次打开会被拦截。把应用拖到“应用程序”后，在终端运行：

The app isn't signed with Apple, so macOS blocks it at first. Move it to Applications, then run this in Terminal:

```sh
xattr -dr com.apple.quarantine "/Applications/Antigravity Agent.app"
```
