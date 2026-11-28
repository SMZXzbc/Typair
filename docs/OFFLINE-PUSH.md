# 好友离线消息提醒

鸿蒙客户端接入 `@kit.PushKit`。用户开启“好友消息提醒”并允许系统通知后，客户端绑定当前登录会话的匿名 profileId，再上报 Push Token。前台沿用本地好友通知，云通知使用 `foregroundShow:false`；同一正式消息在两条通道中使用相同 appMessageId 去重。前台推送回调也会重新读取实际消息，经过原有好友通知规则处理。

通知固定显示“Typair / 你收到了一条好友消息”，不向华为推送聊天正文、昵称、附件、输入草稿或临时房间内容。点击通过启动参数携带会话和接收账号标识，恢复登录后重新核验当前账号与会话访问权限，再打开好友聊天。临时房间不会被通知跳转打断。

服务端在好友正式消息提交的同一 SQLite 事务中写入 push_outbox。队列落盘，可在重启后恢复；短暂失败最多重试 6 次，超过一小时过期。发送前重新检查有效登录、好友关系、已读位置、清空记录和在线/隐身/勿扰偏好。失效 Token 被删除；退出、换号、换 Token 或关闭提醒会移除对应旧队列。已经由华为接受的通知无法依靠本地队列撤销，账号匿名绑定和 Token 失效负责隔离后续旧账号通知。所有推送接口均需有效登录，不接受客户端指定接收账号。

## 华为后台设置

1. HarmonyOS 开发者中心 → 应用管理 → Typair（com.chating.local）→ 基础信息 → 开放能力管理，勾选推送服务并保存。
2. 开发者管理 → 凭证 → 项目级凭证 → 服务账号凭证，创建属于 Typair 项目的凭据并保存生成的私钥 JSON。不要把文件内容发到聊天或提交进仓库。
3. 本地运行 `node scripts/configure-push.mjs --account "下载的私钥 JSON 完整路径" --test`。脚本仅校验格式，复制到忽略目录并配置 `.env`，不会向真实用户发送通知。开发调试使用测试消息；正式发布去掉 `--test` 并检查消息自分类 IM 权益。
4. 开通推送后重新生成匹配应用和设备的 Profile，并更新 DevEco 签名。调试阶段需要勾选 Push Kit 能力；上架必须使用开通后的发布 Profile 和发布证书。不能使用其他应用或不同开发者的 Profile。
5. 本地服务使用 `npm start` 读取 `.env`。已运行的旧进程需重启才会加载新代码和配置。实际好友使用还需要稳定在线的 HTTPS 服务。

没有配置时服务报告 `configured:false`，设置页明确提示离线提醒尚未开通，不会假装已接入。私钥错误或项目不匹配会让服务启动失败，错误只给出配置错误代码，不输出密钥。

## 服务器部署

将 `deploy/secrets/huawei-push.json` 放到服务器同一路径，确保容器内 node 用户可读、其他无关用户不可读。在 `deploy/.env` 填写 DOMAIN、ACME_EMAIL 和 HUAWEI_PUSH_PROJECT_ID。使用：

```sh
docker compose --env-file deploy/.env -f deploy/compose.yaml -f deploy/compose.push.yaml up -d --build
```

私钥通过只读目录挂载到 `/run/typair-secrets/huawei-push.json`，不会打包进 HAP、前端或 Docker 镜像。生产推送使用华为 V3 接口与 PS256 服务账号 JWT，令牌在服务端缓存并提前更新。

## 真机验收

使用测试账号，开启系统和应用内提醒；依次测试前台其他页、正在阅读对应聊天、退到后台、从最近任务划掉以及重新联网。好友发送正式消息应收到不含正文的通知，点击冷启动或热启动应进入对应聊天。检查退出后旧通知、账号切换、隐身、勿扰、关闭提醒和系统撤销通知权限；草稿和临时房间不能触发推送。系统强制停止、断网或系统通知设置仍会影响送达，不能承诺所有情况下必达。

自动测试：`node --test tests/offline-push.test.mjs harmony/tests/native-cloud-push.test.mjs harmony/tests/native-continuity.test.mjs`。测试使用内存数据库与受控华为 SDK/发送器，不代表真机云通道已验收。

2026-10-18 已在用户连接的手机安装 0.2.24，以新调试 Push Profile 完成实际 Token 注册；结束应用进程后，华为 V3 测试推送送达系统通知栏，点击通知冷启动进入指定好友聊天。测试没有创建或发送好友聊天消息，完成后已恢复隐身并核对推送注册移除。全量服务端/原生测试 205 项通过，V3 格式联调修正后的通知专项 29 项再次通过。证据见 `artifacts/offline-push/20261018/summary.json`。这不替代正式 HTTPS 部署、发布签名及正式消息分类权益验证。

接口依据：[华为推送开通说明](https://developer.huawei.com/consumer/cn/doc/harmonyos-guides/push-config-setting)、[服务账号 JWT](https://developer.huawei.com/consumer/cn/doc/harmonyos-guides/push-jwt-token)、[V3 请求参数](https://developer.huawei.com/consumer/en/doc/harmonyos-references/push-scenariozed-api-request-param)。
