# Typair

你还在写，TA 就能看见。来同页聊一会儿，发一张贴纸，或者两个人接着写完一句话。

[跳到鸿蒙手机 USB 安装步骤](#鸿蒙手机-usb-安装)

## 手机端功能预览

<p align="center">
  <a href="docs/images/typair/01-typair-same-page.png"><img src="docs/images/typair/01-typair-same-page.png" alt="实时共写：两个人，写在同一页" width="47%"></a>
  &nbsp;
  <a href="docs/images/typair/02-typair-stickers.png"><img src="docs/images/typair/02-typair-stickers.png" alt="贴纸互动：把贴纸飞到对面" width="47%"></a>
</p>

<p align="center">
  <a href="docs/images/typair/03-typair-sentence-challenge.png"><img src="docs/images/typair/03-typair-sentence-challenge.png" alt="一起扩写：一句话，两个人接着写" width="47%"></a>
  &nbsp;
  <a href="docs/images/typair/04-typair-private-room.png"><img src="docs/images/typair/04-typair-private-room.png" alt="临时双人房：开一间房，只坐两个人" width="47%"></a>
</p>

## 鸿蒙手机 USB 安装

用 Windows 电脑和支持数据传输的 USB 线，将 Typair 安装到支持 HarmonyOS NEXT 的华为手机。

1. **准备工程**。在 GitHub 点击 **Code → Download ZIP**，解压完整源码。双击根目录的 `prepare-harmony.cmd`，再用 DevEco Studio 打开 `harmony` 文件夹，按提示安装 SDK 并等待工程同步。
2. **连接手机**。开启手机的开发者模式和 **USB 调试**，插上数据线，并在手机弹窗中允许这台电脑调试。
3. **签名并安装**。在 DevEco Studio 打开 **File → Project Structure → Project → Signing Configs**，登录华为账号并开启 **Automatically generate signature**。在顶部选择手机和 `entry` 模块，点击绿色 **Run ▶**。安装完成后，Typair 会在手机上打开。

如果 DevEco Studio 找不到手机，先确认手机已解锁、数据线支持传输，并且手机已允许 USB 调试。

[详细安装步骤与常见问题](docs/HARMONYOS-USB-INSTALL.md)
