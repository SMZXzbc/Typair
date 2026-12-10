# 从源码用 USB 安装 Typair

准备一台 Windows 电脑、一根支持数据传输的 USB 线，以及支持 HarmonyOS NEXT 的华为手机。工程声明的最低系统版本为 HarmonyOS 5.0（API 12）。你可以在自己的电脑上签名和安装，无需提交应用市场审核。

1. 用电脑打开 [Typair 仓库](https://github.com/SMZXzbc/Typair)，点击 **Code → Download ZIP**，解压后打开含有 `README.md` 和 `harmony` 文件夹的目录。
2. 安装 DevEco Studio，并按提示安装工程所需的 HarmonyOS SDK（目标 API 26）。 [下载 DevEco Studio](https://developer.huawei.com/consumer/cn/deveco-studio/)
3. 双击解压目录里的 `prepare-harmony.cmd`。脚本会在首次运行时生成本地构建配置，并保留已有的签名设置。源码已配置好公网地址 `https://api.typair.cn`，无需安装 Node.js 或运行本地服务器。
4. 用 DevEco Studio 的 **File → Open** 打开项目中的 `harmony` 文件夹，等待工程同步完成。
5. 在手机的 **设置 → 关于本机** 连续点击版本号，按提示开启开发者模式。用 USB 连接电脑，在 **设置 → 系统 → 开发者选项** 打开 **USB 调试**，并在手机弹窗中允许这台电脑调试。 [华为真机调试指南](https://developer.huawei.com/consumer/cn/doc/harmonyos-faqs/app-debugging-faq-0005/)
6. 确认 DevEco Studio 已识别手机。打开 **File → Project Structure → Project → Signing Configs**，用你自己的华为账号登录并勾选 **Automatically generate signature**。如果界面提供「关联已注册应用」选项，保持未勾选。 [华为自动签名指南](https://developer.huawei.com/consumer/cn/doc/harmonyos-guides/ide-signing-auto/)
7. 在 DevEco Studio 顶部选择这台手机和 `entry` 模块，点击绿色 **Run ▶**。DevEco 会编译、通过 USB 安装并启动 Typair。用 Typair ID 和密码注册或登录，双方可以添加对方的 Typair ID 聊天。

## 安装遇到问题

- **DevEco 看不到手机**。检查 USB 线是否支持传输数据，手机是否已解锁，并确认已允许 USB 调试。
- **自动签名后仍提示 `no signature file`**。如果本地 `harmony/build-profile.json5` 由旧版脚本生成，请打开该文件，在 `app.products` 中找到 `"name": "default"` 对应的对象，在其中补上 `"signingConfig": "default"`，保存后重新同步并运行。准备脚本会保留已有的本地构建配置，避免覆盖现有签名设置。
- **提示签名或包名冲突**。如果手机已有不同签名的 Typair，可在本地 `harmony/AppScope/app.json5` 中把 `bundleName` 改为自己的唯一包名，再为新包名生成自动签名。两个版本可以分别安装。
- **想用自己的聊天服务器**。安装 Node.js 24，在源码根目录运行 `node .\scripts\prepare-harmony-usb.mjs https://你的域名`，再用 DevEco 重新编译安装。
