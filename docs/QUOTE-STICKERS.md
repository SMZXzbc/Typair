# Typair 贴纸资源

「软糯果冻」和「手绘涂鸦」各有 24 张原创贴纸。运行资源位于 `web/assets/stickers/`，选择面板使用 `web/assets/sticker-thumbs/` 的缩略图。`web/chat-catalog.js` 是客户端和服务端共用的贴纸目录。鸿蒙构建从这两处同步资源，保留相同 ID 和图片字节。

旧聊天记录里的贴纸继续用原 ID 读取。旧 SVG 仍随应用分发，新的贴纸选择使用 48 张原创图片。

如果持有存放在 `artifacts/quote-stickers/20261017/` 的原稿和目录文件，可以用 `npm run build:stickers` 重新生成贴纸、缩略图和客户端目录。克隆后的源码已经包含运行资源，可直接构建。

运行 `npm test` 和 `npm run test:native` 可验证贴纸发送、历史兼容及双端行为。
