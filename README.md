# Typair 0.2.30

Typair 是一款双人实时聊天软件，提供 HarmonyOS 客户端和可自部署的 Web 与服务端。用 Typair ID 添加好友，或者通过邀请码开启临时双人房间。双方停留在同一聊天页时，可以看到彼此正在输入的文字。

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

## HarmonyOS 安装

下载并解压完整源码，在 Windows 上运行 `prepare-harmony.cmd`，再用 DevEco Studio 打开 `harmony/`。按说明配置调试签名，通过 USB 安装到手机。

[从源码通过 USB 安装](docs/HARMONYOS-USB-INSTALL.md) · [鸿蒙构建说明](harmony/README.md)

## 本地 Web

在源码根目录使用 Node.js 24 运行以下命令。

```sh
npm ci
npm start
```

打开 [Web 客户端](http://127.0.0.1:4317/) 或 [双人体验台](http://127.0.0.1:4317/lab.html)。Windows 上也可以运行 `.\scripts\start.ps1 -NoOpen`，脚本会显示局域网地址。

好友正式消息保存在聊天历史里。临时房间结束后，双方无法再访问房间内容。未发送的文字只保存在内存中。

## 部署与验证

公网 HTTPS、自定义服务地址及更新方式见 [公网部署](docs/PUBLIC-DEPLOYMENT.md)。升级前可以运行 `node scripts/backup-data.mjs`，为默认位于 `data/chat-ing.sqlite` 的数据库做一致性备份。

```sh
npm test
npm run test:native
npm run test:mobile
```

原生控制器测试使用 DevEco Studio 自带的 TypeScript。浏览器测试需要 Playwright 和 Chromium，可用 `PLAYWRIGHT_MODULE` 和 `PLAYWRIGHT_CHROMIUM_EXECUTABLE` 指定已有安装。
