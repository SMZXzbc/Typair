# 安全中心与运营处置（0.2.30）

用户在主页或会话菜单举报、拉黑，在设置的安全中心查看举报、反馈和申诉。拉黑为双向通信限制，原有本人可见正式历史保留。运营者需实际受理和核查；程序提供工具，不自动判断违法、不代替人工处置。

工单只保存主动描述；用户主动授权且可见的正式消息最多取一条1000字文字片段，不复制附件、位置或全部会话。房间只接受主动说明，不保存房间标识、正文或草稿。工单、申诉、审计从创建日起最多180天，处理更新不会延期；启动及维护任务清理。旧备份按其期限和删除请求另行核查。

运营工具不提供公开管理接口，依赖服务器操作系统对数据库文件的权限。显式指定目标目录和操作者，先检查是正式还是隔离环境；只允许受授权运营者访问，查看证据也记录审计。示例以Linux服务器的实际数据目录为准：

```sh
node scripts/safety-admin.mjs --data-dir /明确的数据目录 --operator 运营者 --action list --kind report
node scripts/safety-admin.mjs --data-dir /明确的数据目录 --operator 运营者 --action inspect --kind report --id 工单ID
node scripts/safety-admin.mjs --data-dir /明确的数据目录 --operator 运营者 --action resolve --kind report --id 工单ID --status reviewing --resolution 已受理正在核查
node scripts/safety-admin.mjs --data-dir /明确的数据目录 --operator 运营者 --action account --user-id 被处理账号ID --state restricted --reason 经核查的处理理由
node scripts/safety-admin.mjs --data-dir /明确的数据目录 --operator 运营者 --action resolve --kind report --id 工单ID --status resolved --resolution 向举报人反馈的处理结果
node scripts/safety-admin.mjs --data-dir /明确的数据目录 --operator 运营者 --action list --kind appeal
node scripts/safety-admin.mjs --data-dir /明确的数据目录 --operator 运营者 --action account --user-id 账号ID --state active --reason 申诉复核后恢复
node scripts/safety-admin.mjs --data-dir /明确的数据目录 --operator 运营者 --action audit
```

工单处理状态为 pending / reviewing / resolved / dismissed；账号为 active / restricted / suspended。处理说明会展示给本人，避免写入举报人隐私和无关敏感信息。需先明确核查结果再限制或恢复账号；软件没有自动封禁阈值。对外举报、报送和正式法律文书由运营者按实际职责处理。

跨进程CLI改动最多250毫秒内清理共享连接，新的请求和推送发送前直接读取最新持久状态；已由第三方接受的通知无法保证撤回。保持服务单实例，临时房间仍只在该进程内存中。

数据权利请求、无法登录投诉及监护人联系仍可通过政策中公布的运营邮箱受理。核对身份时不要求提供密码、验证码或无关证件；对删除、备份恢复和依法保留的处理需留下必要记录。
