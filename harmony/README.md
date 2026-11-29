# Typair HarmonyOS 0.2.30

应用包名为 `com.chating.local`，版本代码为 `200030`。工程兼容 HarmonyOS 5.0（API 12），目标 SDK 为 API 26。

## USB 安装

从完整源码执行 `prepare-harmony.cmd`，然后在 DevEco Studio 打开 `harmony/`。调试签名、设备连接和自定义服务器地址见 [USB 安装指南](../docs/HARMONYOS-USB-INSTALL.md)。

构建时，Hvigor 会从同一份源码的 `web/assets/` 同步内置字体、贴纸和共用图标。保留完整的源码目录结构即可。

## 命令行构建

在仓库根目录运行以下命令。DevEco Studio 安装在其他位置时，用 `-DevEcoPath` 指定目录。

```powershell
.\harmony\build.ps1 -Mode debug
npm run test:native
```

默认构建产物位于 `harmony/entry/build/default/outputs/default/`。真机安装需要与设备匹配的签名。

正式上架使用 `.\harmony\build.ps1 -Mode release -Production`。先配置正式 HTTPS 地址和独立的 `release` 产品，再按本机签名配置提供对应的发布证书与 Profile。正式构建产物位于 `harmony/build/outputs/release/`。 [正式服务配置](../docs/PUBLIC-DEPLOYMENT.md#鸿蒙正式地址)
