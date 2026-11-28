# 手机号核验与开通边界（0.2.30）

正式环境自动要求手机号核验；账号可以先登录管理、查看政策、举报申诉或注销，未核验不能使用通信接口及推送。旧账号同样需要补验，不迁移为“已核验”，华为账号绑定不代替手机号核验。未成年声明仍按原规则阻断；本功能不验证真实年龄、身份证或监护人身份。

代码已支持阿里云国内短信 `SendSms`，使用 ACS3-HMAC-SHA256、固定 HTTPS 域名、8秒超时及禁止重定向。没有配置服务时返回明确的未开通状态，不发送测试短信、不提供公开跳过核验的接口。

运营者须先确认服务商对个人主体、签名、模板和当前业务类别的适用条件，开通并审核通过后，配置服务器的安全环境变量：

```dotenv
IDENTITY_PROVIDER=aliyun-sms
ALIYUN_SMS_ACCESS_KEY_ID=通过安全配置提供
ALIYUN_SMS_ACCESS_KEY_SECRET=通过安全配置提供
ALIYUN_SMS_SECURITY_TOKEN=
ALIYUN_SMS_SIGN_NAME=审核通过的签名
ALIYUN_SMS_TEMPLATE_CODE=SMS_审核通过的模板编号
IDENTITY_PHONE_PEPPER=至少32字符的独立随机值
```

模板使用 `code` 参数。应用客户端不会收到 AccessKey。使用仅授予必要短信发送权限的服务凭据；不要复用推送私钥，不把密钥写入源码、材料或截图。妥善备份摘要密钥，变更会导致无法用同一摘要识别旧绑定，须先制定迁移方案。

验证码5分钟有效、最多5次尝试，绑定发起账号和当前登录会话；重启失效。每账号及手机号每天最多5次、至少间隔60秒；网络桶30次/天、全局100次/天，初始小规模额度需结合业务和供应商风控评估。限流桶持久保存并清理超过24小时的窗口，代理部署下使用连接地址作为保守全局网络限制，不信任客户端伪造的转发头。真实短信可能计费，不自动重试供应商发送。

账号数据库保存带密钥手机号摘要、掩码、提供方、核验及同意时间；验证码仅内存摘要，明文手机号仅用于本次发送，不持久保存。注销清理核验记录。手机号变更和纠错由运营者核查，未实现无需验证的自助换绑。短信并不证明年龄，不能据此开放未成年人或宣称已经完成身份证实名认证。

用户端接口：`GET /api/account/identity`、`POST /api/account/identity/send`、`POST /api/account/identity/verify`。不提供管理端伪造核验或审核账号免验功能。正式审核账号须按实际开通方式核验，或者由商店认可的正式审核机制配置，不能造假实名。

本轮隔离测试使用进程内注入的模拟发送器，不依赖真实手机号、不会产生短信费用。真实服务联调仍需开通服务并由本人输入验证码。

依据：[阿里云 SendSms](https://api.aliyun.com/document/Dysmsapi/2017-05-25/SendSms)、[V3签名机制](https://help.aliyun.com/zh/sdk/product-overview/v3-request-structure-and-signature)、[短信签名要求](https://help.aliyun.com/zh/sms/user-guide/sms-signature-faq)。
