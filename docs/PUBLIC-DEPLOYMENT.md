# 公网与 HTTPS 部署

本项目提供鸿蒙 App 后台的 HTTPS 部署配置。实际云端是否已更新，以服务器执行结果和验收为准。

## 架构

公网 HTTPS → Caddy → 单实例 Node.js 24 → 持久 SQLite 数据卷。只对外开放 80、443，应用 4317 端口留在 Docker 私有网络。Caddy 自动申请与续期证书，SSE 使用独立不缓冲通道。当前在场、草稿与临时房间位于单进程内存，不能把 app 直接扩成多个副本。

## 准备

1. 准备一台支持 Docker Engine 与 Compose 的 Linux 服务器、实际域名及可收信的证书通知邮箱。内存和 CPU 配额是初始配置，需要按目标并发压测调整。
2. 将域名 A 记录指向服务器；若配置 AAAA，IPv6 也必须真实可达。开放 TCP 80/443；UDP 443 用于可选 HTTP/3。不要开放应用 4317 或数据库目录。
3. 按发行地区和实际业务准备所需备案与材料。代码不代替备案、正式发布签名或商店审核。
4. 上传源码时排除本地 `data/`、签名、`.env` 和 artifacts；若迁移已有数据，使用下述一致性备份，单独受控传输，不上传测试账号和隐私内容。

## 启动

在服务器的项目根目录：

```sh
cp deploy/.env.example deploy/.env
# 编辑 deploy/.env：填写实际 DOMAIN 和 ACME_EMAIL，删除示例值。
docker compose --env-file deploy/.env -f deploy/compose.yaml config --quiet
docker compose --env-file deploy/.env -f deploy/compose.yaml up -d --build
docker compose --env-file deploy/.env -f deploy/compose.yaml ps
```

域名只填主机名，不带协议、端口和路径。Caddy 需要访问公网证书服务，证书保存在独立持久卷。生产后端没有 `PUBLIC_ORIGIN=https://实际域名` 和 `TRUST_PROXY=1` 就拒绝启动；拒绝不同来源的浏览器请求及绕过 HTTPS 代理的 API 请求。

证书机制见 [Caddy 自动 HTTPS](https://caddyserver.com/docs/automatic-https)，事件流配置见 [Caddy reverse_proxy](https://caddyserver.com/docs/caddyfile/directives/reverse_proxy)。

## 鸿蒙正式地址

在开发电脑项目根目录，用实际域名替换示例参数：

```powershell
node scripts/configure-service.mjs --origin https://你的实际域名
.\harmony\build.ps1 -Mode release -Production
```

配置脚本生成 `ServiceEndpoint.ets` 和网络策略；正式模式移除开发 HTTP 例外，忽略旧设备保留的局域网地址，隐藏登录页的连接设置，所有 API、附件和 SSE 只连接配置的正式 HTTPS 地址。正式构建会检查地址和禁止明文策略；示例域名、IP 和局域网地址不能作为正式配置。

服务地址切换后会重新登录，因为本地安全凭据按服务来源隔离。不会把本地账号 token 发给新的服务器。需要恢复开发配置时：

```powershell
node scripts/configure-service.mjs --development --origin http://10.21.168.31:4317
```

公网 Caddy 只转发 `/api/*` 和健康检查 `/health`，保留 `/api/events` 的不缓冲事件流。首页、`/index.html`、`/lab.html` 及网页静态资源统一返回 404。此配置用于只提供鸿蒙 App 与后台接口的部署；本地开发仍可使用网页。

`deploy/apply-api-only.sh` 是旧版代理路由脚本，只更新 Caddy，不能用来升级应用、部署新增接口或完成本版发布。完整更新使用下述 `release-production.sh`。旧脚本仍保留用于历史核对。

## 验收

- 从移动数据网络访问 `https://实际域名/api/health`，核对版本及 `samePage` 能力；检查证书链有效、HTTP 跳转 HTTPS。
- 确认 `/`、`/index.html`、`/lab.html` 和网页静态资源返回 404；`/api/events` 在未登录时仍返回 401。
- 用两个隔离测试账号，在两种网络环境验证登录、持续中文输入、消息、图片/语音、邀请、轻敲、断线重连。
- 连续观察 SSE 的事件到达延迟，确认代理没有将多次打字攒成一批。
- 从外部确认 4317 端口不可访问；没有登录时私有媒体、互动和消息接口仍拒绝访问。
- 完成真机系统键盘、后台恢复、大字体及负载下的帧率、耗电与延迟验收。

本机没有 Docker 引擎，未实际启动这套容器或签发公网证书。本地验证覆盖生产配置约束、代理头检查、来源限制和现有鉴权；公网可用性必须在实际域名和主机准备后验证。

## 数据、日志与更新

```sh
docker compose --env-file deploy/.env -f deploy/compose.yaml exec app node scripts/backup-data.mjs
```

备份使用 SQLite 在线备份 API，包含一致的 WAL 状态，存放在持久卷的 `/app/data/backups/`。定期将加密备份复制到另一存储，并实际演练恢复；临时房间不在常规数据库中，重启会结束临时房间。

更新前备份、安排维护时间，再构建并重建 app。保留上一个镜像以便回滚；不要使用 `docker compose down -v`，它会删除数据库和证书持久卷。恢复数据应先停止 app，确认目标卷并恢复完整一致性备份后再启动。

不记录请求正文、Authorization、草稿、消息或访问查询 URL。Docker 日志已设置大小轮转；需为证书失效、服务退出、磁盘不足、备份失败配置实际告警。容器重启策略不能代替外部监控。

HTTPS 保护客户端至服务器的传输；当前没有端到端加密，不能宣称服务器无法读取聊天内容。

## 0.2.30 发布准备与可执行更新（2026-10-29）

此流程已做本地脚本及模拟验证，尚未登录云主机或在真实 Docker 上执行。APP备案官方核实、华为类别/主体资质、实际短信通道、真机和审核账号验收分别记录为待办，不因服务器准备完成而自动通过。用户先提供 `京ICP备12345678号`，随后补充完整APP号码 `京ICP备12345678号-1A`；当前项目已同步展示完整APP号码，官方记录核验仍为false。

开发电脑先运行：

```powershell
node scripts/configure-release-info.mjs --filing-number 京ICP备12345678号-1A
node scripts/verify-release-readiness.mjs
node scripts/prepare-server-release.mjs
```

备案配置同时生成网页 `web/release-config.json` 和原生 `ReleaseConfig.ets`。配置检查仅核对语法和一致性，不代表官方备案核验；缺少APP完整号码时商店预检会失败。预检缺公网、短信配置、真机或审核账号证据时返回非零并明确列出阻塞，仍可准备服务器安装包。

打包工具只收集列明的源码、部署文件和少量公开原生配置，拒绝符号链接、路径跳转和疑似凭据文件；不打包任何 `.env`、`deploy/secrets`、生产数据、备份、签名、`artifacts`、`node_modules` 或旧发布报告。输出包含逐文件SHA256清单、服务器压缩包及校验值，输出目录不能已存在。打包后若继续修改源码，须重新生成服务器包。

在阿里云控制台由本人登录并建立主机终端后，将压缩包上传到专用的新目录，核对传输前后SHA256，再解压。保留旧发布目录、新候选目录、现有生产环境文件及真实Compose项目名。不要把本地数据库上传覆盖生产数据。以下路径和项目名需要替换为现场核实值：

```sh
sudo bash /srv/typair/releases/0.2.30/deploy/release-production.sh \
  --project-dir /home/admin/typair-0.2.28 \
  --release-dir /srv/typair/releases/0.2.30 \
  --env-file /home/admin/typair-0.2.28/deploy/.env \
  --compose-project typair --expected-version 0.2.30 --plan
```

`--plan` 是默认模式，不调用Docker、不改生产配置或数据。检查现场配置、选定维护时间并获得本次生产变更授权后，用同样参数把 `--plan` 改为 `--apply`。脚本要求root，以保证离线数据快照和恢复文件仅root可读。不需要把服务器密码、SSH私钥、短信密钥或推送凭据粘贴到聊天中。

若当前生产启用了推送或其他Compose扩展，必须用 `--current-override /绝对路径/原扩展.yaml` 保留回滚配置，同时用 `--new-override /绝对路径/新扩展.yaml` 显式指定新版本配置，可重复传入。这些配置文件应独立保留；服务器压缩包没有真实服务账号文件。`--current-compose` 可显式指定原主配置，默认是原目录下 `deploy/compose.yaml`。不要省略已启用的生产扩展。

脚本的更新步骤：

1. 校验候选源码哈希及版本，校验原/新Compose配置，构建候选镜像并校验Caddy配置。确认候选与现有应用使用完全相同的实际命名数据卷；不符即停止。
2. 给原应用及Caddy镜像保留独立标签。停止Caddy和应用，检查没有其他运行容器挂载数据卷，再离线归档数据库、WAL及附件。快照在原目录 `deploy/releases/<UTC时间戳>/data.tar`，不递归复制旧备份目录。更新会结束内存临时房间。
3. 用新镜像启动应用，允许其执行数据迁移，但先检查内部版本、五政策、同意和安全接口鉴权。随后开启只允许健康与政策读取的维护代理，其余API返回503，禁止接受新的通信写入。
4. 从维护代理验证正式HTTPS、HTTP跳转、版本、政策正文和服务端同意状态，通过后再恢复正常路由，执行最终公开鉴权/关闭网页路由检查。

**回滚边界：**正常路由开放前失败，会停应用及代理，恢复离线完整数据快照，再启动原应用和Caddy镜像，避免旧代码直接读取已迁移数据库。开始开放正常路由后若最终验收失败，脚本停止应用及公网代理，并保留当前数据和旧快照；此时可能已有新用户写入，禁止自动恢复旧快照。运营者须先另存当前数据、核对新旧差异，再选择修复继续或人工恢复。`deploy/releases/<时间戳>/status` 记录状态，`images.txt` 和 `start-old-images.command` 记录旧镜像与启动命令；单独启动旧镜像不等于完成数据库恢复。

脚本不删除任何命名数据卷或镜像，也不会执行 `docker compose down -v`。离线快照在生产主机上，包含用户数据，须保持root权限，按真实保留规则在恢复验证和保留期限结束后人工处置；它不属于应用内30天自动清理工具管理的快照。发布完成后保留候选目录，因为运行中的Caddy仍绑定该目录的配置。后续更新以该候选目录作为新的 `--project-dir`；对应镜像由新发布工具再捕获，不依赖重新构建旧源码。

## 独立公网验收和发布阻塞

```powershell
node scripts/check-release-public.mjs --origin https://api.typair.example --version 0.2.30
node scripts/verify-release-readiness.mjs --public-report 新生成的公网报告.json
```

公开检查只做未登录读取，不创建账号、不发送消息。它核对两个健康地址的精确版本、政策版本及五个HTML、HTTP到同域HTTPS的跳转、安全/同意/事件流接口的401，以及首页、实验室和网页资源的404。不会跳过TLS校验；DNS、证书、HTTP错误和旧版本都记为失败。每次创建新时间戳报告，不覆盖2026-10-18的历史记录。主机内的自检仍需从独立外网和移动数据复查。

新部署脚本在数据卷 `backups/public-maintenance-*.json` 与 `backups/public-release-*.json` 保存只含公开检查结果的报告。维护模式报告不能作为商店上线通过证据。商店预检只接受24小时内、同域同版本同政策且检查项齐全的正常公网报告。

`verify-release-readiness.mjs` 默认不读取 `.env`。需要核对服务器生产环境时，可在安全终端由Node `--env-file` 参数注入指定环境文件；输出只有配置是否存在/格式合适的布尔值，永不输出密钥值。Compose已显式传入 `IDENTITY_PROVIDER`、阿里云短信字段与 `IDENTITY_PHONE_PEPPER`；提供方未开通时继续保留身份短信通道阻塞。字段与接入边界见 `docs/IDENTITY-VERIFICATION.md`。仅配置字段齐全不等于短信实发、身份认证或监管审核已经通过。

可通过 `--store-evidence /安全路径/已核实证据.json` 输入运营者已核实的布尔字段：`appFilingVerified`、`qualificationConfirmed`、`realIdentityVerificationConfirmed`、`nativeAcceptancePassed`、`reviewAccountsVerified`、`storeAssetsReady`。这些是运营者声明，工具不自动授予资质或商店审批；缺少外部证据时须继续保持false，不得为消除阻塞而改成true。

2026-10-29北京时间08:58只读公网复查：健康地址实际仍为0.2.28，五个政策页面404，`/api/legal/status`401；HTTP健康地址已308跳转HTTPS，首页及网页版入口404。证据保存在 `artifacts/store-readiness/20261029/public-check-2026-10-29T00-58-22-432Z.json`，没有更新服务器。2026-10-18报告保留原样。
