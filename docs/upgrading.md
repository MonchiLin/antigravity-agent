# Upgrading from 1.x / 从 1.x 升级

[English](#english) | [中文](#中文)

## English

Version 2.0 no longer replaces the sign-in on your computer. Each account now runs separately, so **you need to add your accounts again**. Accounts and exported files from 1.x can't be imported.

1. Install 2.0:

   | How you installed 1.x | How to upgrade |
   |---|---|
   | Windows installer, macOS | Update from within 1.x, or install the new download over it |
   | Windows portable | There is no portable version of 2.0. Use the installer, then delete the old exe |
   | Linux deb | The updater in 1.x can't install 2.0. Download and install the new deb |
   | Linux Flatpak | 2.0 isn't available as a Flatpak. Uninstall the old version, then use the deb or the AppImage |

2. Install `agy` and add your accounts as described in [Get started](../README.md#get-started).
3. If you used the editor extension, install the new `.vsix` from [Releases](https://github.com/MonchiLin/antigravity-agent/releases). It replaces the old one, which can't connect to 2.0.
4. Once you no longer need 1.x, delete the `.antigravity-agent` folder in your user folder. It contains your 1.x accounts, including their sign-ins. Version 2.0 neither reads nor deletes it.

Your usual Antigravity stays signed in to its current account and keeps its settings and conversations. 1.x is no longer maintained, so please upgrade soon.

## 中文

2.0 不再替换系统里的登录，而是让每个账号独立运行，所以**账号要重新添加**。1.x 的账号和导出的配置文件都不能导入。

1. 安装 2.0：

   | 1.x 的安装方式 | 怎么升级 |
   |---|---|
   | Windows 安装版、macOS | 在 1.x 里点更新，或下载新安装包覆盖安装 |
   | Windows 便携版 | 2.0 没有便携版，请下载安装版，再删除旧的 exe |
   | Linux deb | 1.x 里的更新装不上，请下载新的 deb 安装 |
   | Linux Flatpak | 2.0 不提供 Flatpak，请先卸载，再安装 deb 或使用 AppImage |

2. 按[开始使用](README.zh-CN.md#开始使用)安装 `agy` 并添加账号。
3. 用过编辑器扩展的话，从 [Releases](https://github.com/MonchiLin/antigravity-agent/releases) 下载新的 `.vsix` 安装，会替换旧扩展。旧扩展连不上 2.0。
4. 确认不再需要 1.x 后，删除用户目录里的 `.antigravity-agent` 文件夹。里面是 1.x 的账号，含有登录信息，2.0 不会读取，也不会替你删除。

你平时用的 Antigravity 保持现在登录的账号，设置和对话都不变。1.x 不再维护，请尽快升级。
