# 华为账号绑定、登录与密码找回

原生端保留现有 Typair ID 与本地账号系统。在「主页底栏 → 设置 → 账号与安全 → 账号管理 → 华为账号」验证当前 Typair 密码，随后调用系统 Account Kit 完成身份验证并绑定。一个华为账号只能绑定一个 Typair 账号，一个 Typair 账号只能绑定一个华为账号。不自动合并或新建账号，不改动好友和消息。

登录页提供「华为账号登录」与「忘记密码」。未绑定的华为身份会得到先登录现有账号再绑定的提示。找回需要输入原 Typair ID、新密码及确认密码，再验证匹配的华为账号。重设成功后撤销该账号的所有旧登录，重新使用新密码登录；不在找回流程中自动登录。

解绑同时要求当前 Typair 密码及匹配的华为身份。解绑会撤销所有旧登录，原 Typair 密码仍可使用。注销 Typair 账号时删除华为绑定，不能使用该身份恢复已注销的账号。

## 配置

在 AppGallery Connect 中核对 **Typair 应用**的 Client ID、签名和公钥指纹。Client ID 是公开应用标识，不是项目 Client ID，也不是推送服务账号。若控制台的应用 Client ID 与 APP ID 相同，可使用相同值；若不同，必须使用应用 Client ID。更新配置：

```powershell
node scripts/configure-huawei-account.mjs --client-id <应用的ClientID>
.\harmony\build.ps1 -Mode release
npm start
```

脚本只同步 `.env` 的 `HUAWEI_ACCOUNT_CLIENT_ID` 和原生 `module.json5` 的 `client_id`，保留现有推送配置。服务变量为空时停用华为入口，原密码登录不受影响。Docker 部署另需在 `deploy/.env` 中设置同一公开 Client ID。正式环境使用已有 HTTPS 部署配置；当前本机 HTTP 仅供开发调试。

本流程使用签名 ID Token 验证，不需要 Client Secret，不读取手机号、头像、昵称或邮箱。无需为此申请获取手机号权限。系统账号授权、真实首次绑定与真实找回密码须由用户在手机上完成。

## 服务端验证

`server/huawei-identity.mjs` 从固定华为 HTTPS JWKS 地址取公钥，支持 RS256/PS256，限制 RSA 最小 2048 位。不根据客户端 token 中的 URL 获取密钥，不接受 HS256 或无签名算法。校验签名、固定 issuer、已配置 audience、可选 azp、有效期、最近签发时间和服务端 nonce；不用调试用 tokeninfo 接口替代签名验证。

每次操作先申请 5 分钟有效的挑战。挑战用途隔离，绑定和解绑还绑定当前账号及当前会话；服务端仅保存 nonce 哈希。完成请求在异步验签前原子消费挑战，失败也不能重放。公钥请求限时并缓存，公开接口限流，过期挑战会清理，存储有数量上限。绑定只保存按 issuer、Client ID 和 sub 派生的标识哈希，不存原始 ID Token 或 OpenID。

| 接口 | 用途 |
| --- | --- |
| `GET /api/auth/huawei/status` | 公开服务是否配置 |
| `POST /api/auth/huawei/challenge` | 请求登录、找回、绑定或解绑的一次性挑战 |
| `POST /api/auth/huawei/login` | 已绑定华为身份登录，生成常规 Typair 会话 |
| `POST /api/auth/huawei/reset` | 匹配原 ID 后重设密码、撤销旧会话 |
| `GET /api/account/huawei` | 本人的绑定状态和时间 |
| `POST /api/account/huawei/bind` | 完成绑定 |
| `POST /api/account/huawei/unbind` | 完成解绑并撤销旧会话 |

增量新增 `huawei_bindings` 和 `huawei_challenges` 表，不重建原用户或消息表。密码重设沿用 scrypt，绑定/解绑沿用当前密码验证与限流。异步验签后重查会话，重设落库前重查绑定及密码版本。客户端复用原安全会话保存和推送恢复流程；过期页面、旧登录与已取消流程的迟到结果不覆盖新登录。

## 验证与边界

`tests/huawei-accounts.test.mjs` 与 `harmony/tests/native-huawei-account.test.mjs` 使用独立内存数据库和专用 RSA 测试密钥，验证绑定、保留好友/消息、登录、重设、解绑、注销、错误签名/audience/nonce/有效期、重放、会话隔离、异步撤销、取消授权及迟到回调。测试密钥只存在于测试模块，真实服务不导入该模块，不以测试桩代替华为生产公钥。

这些测试不等于真实华为云联调。手机上的系统授权、控制台签名配置是否生效、真实账号首次绑定、退出后的华为登录、真实找回需另外验证。证据保存在 `artifacts/huawei-account/20261018/`；不要在日志或报告保存密码、ID Token 或原始华为身份。

2026-10-18：用户确认 Typair 应用 Client ID 与 APP ID 相同，为 `APP_CLIENT_ID`。0.2.26 已覆盖安装到连接的手机，本机服务同步更新。用户已在手机完成首次绑定，并退出后使用华为账号成功登录，确认仍为原账号，好友及聊天记录保留。真实账号密码未执行重设；找回流程通过隔离账号验证。

官方参考：[ID Token 校验](https://developer.huawei.com/consumer/cn/doc/hms-references/account-verify-id-token)、[Account Kit 错误码](https://developer.huawei.com/consumer/cn/doc/harmonyos-references/account-api-error-code)、[华为 OpenID 元数据](https://oauth-login.cloud.huawei.com/.well-known/openid-configuration)。原生 API 依据当前 DevEco SDK 的 `@kit.AccountKit` 与 `@hms.core.authentication.d.ts`。
