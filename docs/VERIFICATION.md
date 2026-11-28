# 本地验收记录

当前版本 0.2.18（2026-10-18）：新增原生安全登录恢复、前台好友消息系统提醒和首次对话引导。最新交付边界及验证见 [登录恢复与首次对话](CONTINUITY.md)；下文为历史验收记录，其中“令牌仅驻留内存”的旧限制已由 0.2.18 更新。华为后台与关闭后的离线推送按当前安排暂缓开通。

## 消息页与个人主页更新（2026-10-16，最新）

Web 与 HarmonyOS 原生端完成 QQ 式页面组织调整，保留 Typair 配色和真实业务。消息页顶部精简为头像、昵称、实际连接状态和加号，下面为搜索和会话；创建／加入大卡片与底部重复连接栏已移除。加号白色菜单为“创建双人房间”“搜索房间”“添加好友”，搜索房间仍通过六位邀请码加入。点击头像进入封面加资料卡及纵向功能行个人主页，保留资料、此刻状态、话题、动态／共同回忆、互动通知、设置与原有隐私规则；没有新增钱包、会员或虚构统计。

| 本轮验证 | 实际结果 | 证据（artifacts/home-profile 下） |
|---|---|---|
| 新消息页／菜单／个人页浏览器专项 | 13/13，通过 | qa-home/qa-home-profile.json |
| 原聊天浏览器回归 | 18/18，通过 | qa-chat/qa-ui.json |
| 社交浏览器回归 | 18/18，通过 | qa-social/qa-social-ui.json |
| 搜索、历史、图片和评论体验回归 | 12/12，通过 | qa-experience/qa-experience.json |
| 登录注册浏览器回归 | 11/11，通过 | qa-auth/qa-auth.json |
| 启动品牌浏览器回归 | 13/13，通过 | qa-branding/verification.json |
| 原生控制器与启动时钟 | 11/11，通过 | native-tests.log |
| 上述浏览器异常 | 未处理 JavaScript 异常为 0 | 各报告 errors 均为空 |
| 原生 ArkTS／ArkUI、资源及现有调试签名构建 | 真实构建通过 | report.json；harmony/BUILD_STATUS.json |
| 新消息／资料页原生安装、视觉及完整业务 | 未执行；准备安装时 HDC 为 Offline，不使用登录注册旧截图代替 | harmony/BUILD_STATUS.json；report.json |

以上 85 项浏览器检查均使用内存数据库、独立测试账号与真实 HTTP/SSE，不连接用户正常服务数据。专项实际通过菜单创建房间，另一浏览器输入邀请码加入；检查菜单外点击、Escape、箭头／首尾键、Tab 环绕与归还焦点；修改资料、状态和话题后查询真实接口；验证设置、动态入口及返回消息页；断网恢复只更新顶部实际连接提示，不重播启动动画。320×568、390×844、768×1024、1440×1080 和长昵称、签名、兴趣边界均无横向溢出。手机视口与浏览器键盘测试不等同 ArkUI 系统键盘验证。

已实际查看 [消息页](../artifacts/home-profile/qa-home/01-home.png)、[加号菜单](../artifacts/home-profile/qa-home/02-plus-menu.png)、[个人主页](../artifacts/home-profile/qa-home/03-profile.png)、窄屏／桌面和长昵称截图。专项可运行 `npm run test:home-profile` 复验。原生包为 [Typair-0.2.0-home-profile-debug-signed.hap](../artifacts/home-profile/Typair-0.2.0-home-profile-debug-signed.hap)，测试、构建、签名包及设备状态汇总于 [本轮报告](../artifacts/home-profile/report.json) 与 [BUILD_STATUS.json](../harmony/BUILD_STATUS.json)。品牌、登录和原生控制器／启动时钟回归结果以该轮报告为准。依用户要求保留手机当前字体，本轮未处理手写字体设置；账号接口、存储键、bundleName、签名和 V4 启动均沿用既有实现。

## 登录注册页面更新（2026-10-16，此前阶段）

Web 与 HarmonyOS 原生端已接入确认的登录注册风格：淡蓝紫柔光背景、居中艺术字标、白色圆角输入框。登录以圆形箭头提交；底部“注册新账号”进入账号、昵称、密码、确认密码四栏页面，以圆形打勾提交；底部“已有账号，去登录”返回。原生右上角齿轮保留既有服务地址设置入口。账号接口、bundleName、签名、存储和会话标识保持不变，启动动画继续沿用 V4。

| 本轮验证 | 实际结果 | 证据（artifacts/auth-redesign 下） |
|---|---|---|
| 登录注册浏览器专项 | 11/11，通过，未处理 JavaScript 异常为 0 | qa-auth/qa-auth.json |
| 原聊天浏览器回归 | 18/18，通过，含界面注册及原有聊天、好友、房间、历史、设置与会话恢复 | qa-chat/qa-ui.json |
| 启动品牌浏览器回归 | 13/13，通过 | qa-branding/verification.json、branding.log |
| 体验专项 | 12/12，通过 | qa-experience/qa-experience.json、experience.log |
| 原生控制器与启动时钟 | 11/11，通过 | native-tests.log |
| 真实 DevEco ArkTS、ArkUI、资源与原有签名构建 | 通过，保持 API 12 兼容目标 | native-build.log；harmony/BUILD_STATUS.json |
| 新登录注册原生真机覆盖安装 | 手机重连后 `install -r` 成功；UID、首次安装时间和签名指纹保持 | device/report.json |
| 登录注册真机静态布局 | 已实际查看圆形箭头登录页、打勾注册页与底部切换入口 | device/01-login.jpeg、device/02-register.jpeg；device/report.json |
| 登录注册系统键盘及完整密码交互 | 未完成，后续因手机锁屏和任务转向新布局中断 | device/report.json |

登录注册专项使用真实 Chromium、隔离内存数据库与测试账号，覆盖：两模式与圆形提交图标、必填/账号格式拦截、确认密码不一致无 POST、密码显隐保留原输入节点和值/焦点/光标、切换模式清密码和错误、真实登录及刷新恢复既有 `chat-ing:` 凭据、真实注册成功、登录/注册忙碌时禁止切换与重复请求、503 后保留值并重试成功。验证 320×568、390×844、768×1024、1280×800 及 390×420 短视口，长错误与 200% 字号均无横向溢出且底部入口可达。短视口不是手机系统键盘模拟。

该阶段修复 Chromium HTML `pattern` 的 Unicode Sets 兼容问题，确保非法账号由表单拦截；原生修复构建时方法名冲突，注册成功后重置登录模式。登录/注册网页预览为 [login.png](../artifacts/auth-redesign/login.png)、[register.png](../artifacts/auth-redesign/register.png)，阶段包为 [Typair-0.2.0-auth-debug-signed.hap](../artifacts/auth-redesign/Typair-0.2.0-auth-debug-signed.hap)。最初 HDC 为 Offline，之后已完成上述覆盖安装与两页静态核对，证据见 [登录注册真机报告](../artifacts/auth-redesign/device/report.json)；没有注册或修改真实账号。系统键盘及密码交互未完整验收，也不将该阶段旧页面截图当作新消息／资料页真机证据。下方 V4 升级及启动视觉证据继续保留为历史记录。

## Typair V4 启动动画正式接入（2026-10-16，此前阶段）

网页与鸿蒙原生端已接入最终确认的启动效果：交叠逐字、底部字标单次扫光、较明显的引号回应与斜向打开、整屏亮化柔焦融白。2秒完成文字，0.8秒打开，120ms纯白停留，200ms进入真实页面，3120ms完成；减少动态600ms。启动初始化并行，账号、数据与原有业务生命周期保持兼容。

| 本轮验证 | 实际结果 | 证据 |
|---|---|---|
| 品牌浏览器专项 | 13/13，通过；实际约3155ms移除，纯白帧白色像素100% | artifacts/branding/applied-v4/verification.json、timeline.json |
| 后端、私有媒体缓存 | 29/29 | artifacts/branding/applied-v4-backend-tests.log |
| 原聊天浏览器 | 18/18 | artifacts/branding/applied-v4/regression/ui/qa-ui.json |
| 社交浏览器 | 18/18 | artifacts/branding/applied-v4/regression/social/qa-social-ui.json |
| 体验专项 | 12/12 | artifacts/branding/applied-v4/regression/experience/qa-experience.json |
| 原生控制器与启动时钟 | 11/11，真实网络控制器及6组启动测试 | artifacts/branding/applied-v4/native-tests.log |
| 鸿蒙编译、资源和原签名 | 通过，真实DevEco构建 | harmony/BUILD_STATUS.json；applied-v4/native-build.log |
| 固定品牌素材 | 20个SVG解析/渲染通过，图标裁切及字标不变核对通过 | artifacts/branding/integration-v4/asset-verification.json |
| 真机覆盖升级与安装身份 | PLR-AL50（API 26，1316×2832）HDC `install -r` 从 0.1.0 升至 0.2.0 成功；UID、首次安装时间、签名指纹保持，未卸载清数据 | artifacts/branding/device-v4/report.json |
| 真机启动视觉与渐变修复 | 百分比渐变轴坐标修复后重建重装，蓝紫图标与渐变字标正确；65 张时间戳截屏约2.52张/秒支持逐字、扫光、对角打开、整屏融白和进入真实登录页的视觉核对 | artifacts/branding/device-v4/typair-device-contact-sheet.jpg、report.json、native-gradient-build.log |
| 真机普通前后台恢复 | Home → `aa start` 的 PID 45984 保持，启动动画未重播 | artifacts/branding/device-v4/report.json |
| 真机启动中切后台 | 冷启动约1050ms后Home，等待约3300ms再启动，直接进入可交互登录页，无残留启动层 | artifacts/branding/device-v4/report.json |

实际网页录屏与静态图在 `artifacts/branding/applied-v4/typair-startup.webm`、`typair-splash-final.png`。浏览器覆盖登录/未登录、320px/手机/平板/桌面/双客户端、慢网/断网/503凭据保留、字体/图形故障、稳定布局、误触焦点、减少动态、导航/重连和生命周期恢复。

V4 阶段已连接上述真实手机并覆盖升级。当时的签名包为 `artifacts/branding/device-v4/Typair-0.2.0-device-verified-debug-signed.hap`，1234669字节，SHA256 `522BD4446FAA2F5D7F598764EE049CA9B339358B9E67140C027B23C541A7F0C9`。真机65张截屏用于视觉核对，不是全帧录屏，不能证明60fps或连续帧流畅性。ArkUI实际帧率、全部键盘/相册/聊天流程、API12设备及系统减少动态实机仍未验证；已登录资料页仅观察，未修改账号内容，不将其计为全业务通过。浏览器生命周期仍为事件模拟，物理Home及恢复另有上述真机证据。首次覆盖安装的身份对照保存在 device-v4/before-install.json 与 after-install.json；随后渐变修复包再次覆盖安装成功并实际截屏。该阶段整理结束时USB设备仍列为Connected，但HDC shell通道开始报 communication channel establishing；上述冷启动和恢复测试已在此前完成，未重置设备或继续操作，该工具限制见report.json。

包名、应用签名配置、会话前缀、设置标识、SQLite路径保持不变。原生原有token仅在进程内保存，冷启动需重新登录，本次未改变该限制；升级保留安装身份不等于新增凭据持久化。正式服务启动前已使用SQLite在线备份API保存一致备份，记录见 `applied-v4/real-data-backup.json`。

## 2026-10-16 自主体验与优化：此前阶段结果

以下为 V4 真机验证之前的自主优化阶段结果；最新状态见顶部消息页与个人主页更新章节，后面的2026-10-15章节也是历史验收。全部自动化使用隔离账号、内存或临时SQLite；该阶段没有停止既有服务或更改真实用户内容。

| 验证 | 本轮结果 | 证据（artifacts/autonomous/20261016T000208+0800 下） |
|---|---|---|
| `npm test` | 29/29 | final-backend.log；含23组服务端及6组私有媒体缓存测试 |
| `npm run test:ui` | 18/18 | final-ui/qa-ui.json；修复后另连续3轮18/18 |
| `npm run test:social-ui` | 18/18 | final-social/qa-social-ui.json |
| `npm run test:native` | 9/9 | final-native.log；5组真实ETS控制器与4组启动生命周期 |
| `npm run test:experience` | 12/12 | final-experience/qa-experience.json；旧消息定位、分页、失败恢复、大图、评论、返回和窄屏 |
| 连续发送异常探索 | 6/6 | final-continuous/qa-continuous-chat.json |
| 社交恢复与慢退出探索 | 7/7 | final-recovery/qa-social-recovery.json |
| 真实浏览器图片读取/缓存 | 5/5 | media-performance/report.json；180图初始6请求、滚动后缓存64、退出全部URL释放 |
| 迟到引用权限恢复专项 | 2/2 | reference-recovery/report.json；旧发送回执与旧历史响应不复活来源 |
| 原生SDK及现有调试签名 | 通过 | native-build-unrestricted.log、native-source-manifest.json、同轮签名HAP |
| 原生设备UI、键盘、相册 | 未执行 | 无连接HDC目标或活动模拟器；不以控制器/编译代替 |

路由清理根因：原 `release(); unroute()` 在响应尚未完成时抢先清理，独立旧顺序25/25复现 `Route is already handled!`；新顺序等待handler完成，25/25通过。初始化即原子写本轮running报告，依赖/浏览器初始化失败也写failed，已实际验证失败路径。

本轮功能、测量口径、回滚及已知边界详见 [AUTONOMOUS-REPORT.md](AUTONOMOUS-REPORT.md)。默认 `artifacts/qa-ui.json` 和 `qa-social-ui.json` 已同步本轮最终结果。

## 0.2 社交升级验收（2026-10-15）

本轮交付新增消息／联系人／动态导航、完整个人主页和八类社交互动；实际服务已升级至0.2.0，运行于4317端口。用户选择“稍后连接手机，先完成电脑体验”，因此新版真机安装和ArkUI操作不冒充已通过。

| 验证层次 | 本轮结果 | 证据和实际范围 |
|---|---|---|
| 服务端HTTP/SSE集成 | **19/19通过** | 原9项+新增10项，`artifacts/qa-backend.xml`；真实图片解码、资料分项隐私、受众/媒体/通知/引用鉴权、邀请过期主动SSE、投票接龙、共同确认和迁移重启 |
| 原有浏览器回归 | **18/18通过** | `artifacts/qa-ui.json`；仅适配新导航/资料入口及空授权头，原聊天断言保留 |
| 新社交浏览器验收 | **18/18通过** | `artifacts/qa-social-ui.json`；三个独立BrowserContext及真实HTTP/SSE，各种发布和互动通过页面操作；权限探测另调用真实接口 |
| 真实数据库兼容迁移 | **逐行核对通过** | `artifacts/qa-migration.json`；users、sessions、friendships、friend_requests、conversations、members、messages全部旧行和旧列值不变，无清库 |
| 实际ArkTS控制器集成 | **3/3通过** | `artifacts/qa-native-controller.xml`；原聊天、全部八类互动、权限撤销/切账号/迟到响应/确认丢失，NetworkKit由Node桥接，使用真实隔离后端 |
| 原生源码、编译和签名 | 真实ArkTS/ArkUI实现，签名构建通过 | 新版产物和最新控制器测试详见`harmony/BUILD_STATUS.json`，不使用浏览器页面代替原生实现 |
| 新版真机安装、系统键盘和原生UI | **未执行** | 本轮HDC未发现设备；用户选择稍后连接。0.1历史安装记录不代表0.2新版验证 |

社交浏览器18组包括：图片头像/封面裁剪与资料保存、状态到期、受众和媒体权限、轻回应改选取消、公开评论、私下引用与撤权、愿聊邀请接受不强跳、投票改选结束、接龙改删结束、共同回忆版本失效/共同发布/撤回、主页话题不自动发送、周回顾逐项引用、中文评论焦点、通知已读、迟到feed响应不能复活内容、编辑评论时撤权立即清源但保留本人未发表文字、确认丢失重试不重复发布、正式消息搜索/跨端未读、标签刷新后恢复未发布动态且保留受众、断网恢复和窄屏布局。这些场景分组共享测试账号与流程，18不是单个HTTP请求数。

最后一次真实数据迁移前备份：`data/backups/before-social-2026-10-15T15-46-55-714Z/chat-ing.sqlite`，另有迁移程序自动备份。原3账号、2好友关系、4会话、21正式消息均保留。图片与业务同库BLOB，SQLite在线备份包含WAL，恢复说明见[SOCIAL-GUIDE.md](SOCIAL-GUIDE.md)。自动化不操作用户真实账号或手机资料。

新增截图来自隔离测试，位于`artifacts/social/`：个人资料、图文动态、共同回忆、320px动态和主页；原聊天截图仍在`artifacts/screenshots/`。已实际查看截图检查布局；未将移动浏览器视口模拟当作系统软键盘或原生大字体验收。

最终0.2.0调试签名HAP为803071字节，SHA256 `BC3AA296718A64010854D50F06528E06EE6708EFA525FF29F871AF4C6981511B`。包名`com.chating.local`、版本码200000，现有签名沿用。尚未在用户手机升级安装。

## 原聊天详细验证与0.1历史设备证据

验证日期：2026-10-15。测试使用隔离内存/临时数据库，用户体验服务的数据目录不被自动化测试清空。正式运行地址为 `http://127.0.0.1:4317/`，测试报告中的随机端口只属于已关闭的测试服务。

## 已实际执行

| 检查 | 结果 | 证据及范围 |
|---|---|---|
| 两个账号、两个独立会话注册登录 | 通过 | Playwright 两个 BrowserContext，真实注册接口与各自 SSE |
| 搜索、好友申请、接受、好友会话 | 通过 | UI 实际操作；服务端另覆盖拒绝/再次申请/权限 |
| 新增、修改、删除、清空、同时输入 | 通过 | 两端 textarea 与对端文字断言；不同作者不互相覆盖 |
| 进入历史/离开/切换暂停草稿 | 通过 | UI 历史暂停/返回恢复；SSE 集成测试覆盖切换会话和退出 |
| 发送只保存一次、局部星星反馈 | 通过 | UI 检查成功状态、动画节点；服务端校验稳定消息 ID 重试与冲突 |
| 发送后暂留 | 通过 | 发送确认后两端对应区域仍显示原句 |
| 下一句替换，历史不变 | 通过 | 真正键入下一句后只显示新输入，历史仍为旧正式消息 |
| 未发送草稿不进入历史或持久化 | 通过 | HTTP/SSE 与数据库测试；历史仅一条正式消息 |
| 非好友邀请码入房 | 通过 | 第三账号通过界面登录并加入新的独立房间 |
| 房间第三人不能加入/读取 | 通过 | 409 已满；403/404 拒绝无权限读取；并发占位集成测试 |
| 结束后只读、邀请码失效 | 通过 | 双方 UI 结束状态；服务端拒绝新消息/草稿/加入，原成员保留历史 |
| 新旧房间、好友会话隔离 | 通过 | 新房间无旧历史/草稿；权限及跨会话 SSE 测试 |
| 刷新与服务重启 | 通过 | UI 刷新恢复账号；SQLite 临时文件重启测试保留资料、好友、消息和房间状态 |
| 断网重连与旧事件/重复请求 | 通过 | BrowserContext offline/online；SSE 重连、revision 与发送围栏回归；强制延迟历史/详情响应验证不丢消息、不复活已结束房间 |
| 手机窄屏、长文字、中文、滑动 | 通过（浏览器范围） | 320×568、390×844、390×500 可用高度；长文本、组合输入事件、CDP 实际触摸左/右滑；未测试手机系统键盘 |
| 资料修改、动画设置、退出 | 通过 | UI 更新并查询持久化资料，退出后旧 token 返回 401 |
| 启动、停止、再启动 | 通过 | PowerShell 实际启动后台进程、健康检查、核对进程身份后停止，再启动成功 |
| HarmonyOS 工程与真机首轮运行 | 编译、调试签名、安装启动及首次联网已观察 | 用户完成自动调试签名，实际 HDC 安装/启动成功；用户自行注册登录并进入原生“我”资料页。完整双端原生聊天尚未验证 |

浏览器完整结果：[qa-ui.json](../artifacts/qa-ui.json)，**18/18 通过**，无未处理 JavaScript 异常。脚本：[verify-ui.mjs](../scripts/verify-ui.mjs)。

服务端执行 `node --test tests/app.test.mjs` 和 `npm test`，**9/9 通过**。最后一次回归总耗时约 2.35 秒，使用真实 HTTP 与 SSE，覆盖：

1. 账号哈希、会话隔离、校验、资料持久化。
2. 好友同意流程、拒绝/重试、好友会话唯一性。
3. 并发双人名额、结束及成员只读权限。
4. 消息幂等、长度/空白检查、历史分页。
5. 实时编辑在场限制、过期草稿版本。
6. 房间结束时尚未读完请求体的并发消息也无法落库。
7. 页面版本、重连、退出和切换不会泄漏草稿。
8. SSE 尚连接但页面没有续约时，45 秒租约正确失效（测试使用短租约）。
9. 服务重启保存账号、好友、房间及正式消息。

原生控制器网络集成测试 **1/1 通过**，最后一次约 6.71 秒。直接转译实际 `.ets` 模型/网络源码并连接真实服务，覆盖中文 SSE 分片、组合输入、页面在场、草稿版本、发送确认丢失及迟到历史/详情响应等场景。NetworkKit 使用 Node fetch 桥接，ArkUI 和平台网络栈没有在此测试中运行。

原生工具链首次执行 33 项构建任务成功。之后用户完成自动调试签名，工程关联已生成签名并重建通过，实际安装产物为 `harmony/entry/build/default/outputs/default/entry-default-signed.hap`（320063 字节）。SHA256 为 `C23843CD46907B090915498FED645159927C381C12DD6EA8930002A6D1DBC91B`。工具链与日志详情见 [原生说明](../harmony/README.md) 和 [构建状态](../harmony/BUILD_STATUS.json)。

### 原生真机首轮观察

- 设备：HUAWEI Mate 70 Pro 优享版，API 26；不记录设备序列号或用户账号标识。
- 使用开发调试 signed HAP 执行 HDC 安装，返回 `install bundle successfully`。
- 启动包 `com.chating.local` 的 `EntryAbility`，返回 `start ability successfully`。
- 用户自行完成注册/登录，已观察到原生“我”资料页面及 `http://10.21.168.31:4317` 服务地址，证明本次原生客户端账号流程和初次本地服务连接可用。
- 未代用户修改资料、发送消息或退出账号；该观察不证明资料修改保存、双端实时聊天、发送动画或房间流程已在原生平台通过。
- USB 手机端到电脑端 `4317` 的反向转发已建立；当前用户界面仍显示上述局域网地址，不将已建立转发等同于实际验证客户端使用了转发通道。

## 截图

截图来自实际浏览器界面与真实通信。截图中的“小月/云朵”等账号只创建在自动化测试数据库；不是产品内置账号。测试结束后数据库关闭。

| 页面 | 文件 |
|---|---|
| 登录 | [01-login.png](../artifacts/screenshots/01-login.png) |
| 好友与字母索引 | [02-friends.png](../artifacts/screenshots/02-friends.png) |
| 聊天列表 | [03-chats.png](../artifacts/screenshots/03-chats.png) |
| 发送后保留/对方输入 | [04-live-moon.png](../artifacts/screenshots/04-live-moon.png) |
| 另一端真实视角 | [05-live-cloud.png](../artifacts/screenshots/05-live-cloud.png) |
| 仅正式消息的历史 | [06-history.png](../artifacts/screenshots/06-history.png) |
| 320px 窄屏长文字 | [07-small-screen.png](../artifacts/screenshots/07-small-screen.png) |
| 我的资料设置 | [08-profile.png](../artifacts/screenshots/08-profile.png) |
| 双手机真实会话列表 | [09-dual-client.png](../artifacts/screenshots/09-dual-client.png) |

## 未执行与限制

- 原生应用已在上述真机完成调试签名、安装、启动及用户自行注册登录，首次资料页与联网已观察；原生端与另一实际客户端的完整聊天流程、系统键盘与中文组合输入、前后台调度、弱网/切网/重连、深色模式/大字体、长文和设备性能仍未完成验收。模拟器运行亦未执行。
- 原生控制器+网络测试使用 NetworkKit 的 Node 桥验证实际 ArkTS 业务源码；真机首轮联网提供额外的平台运行证据，仍不能将所有控制器测试自动记为原生端到端通过。当前 signed HAP 是开发调试包，不是应用市场发布包。
- 手机浏览器的真实软键盘和完整双真机跨设备聊天体验未测试；浏览器移动端检查仍限于 Chromium 移动视口与可用高度变化。
- 本地服务使用 HTTP，没有公网部署、端到端加密、系统推送、聊天图片/语音消息、密码找回、账号注销、举报/拉黑。0.2支持头像、封面和动态图片；聊天仍为一对一文字与基础表情。
- 运行数据保存在本机 SQLite；草稿只存在内存。服务端关闭时两端不能通信。单进程版本不支持直接扩展成多实例集群。
- 后续上架需完成 [发布前清单](RELEASE-CHECKLIST.md)，本轮没有提交审核或发布。

## Typair 品牌与启动页初版（2026-10-16，已由上方V4替代）

已在 Web 与 ArkTS 客户端接入原版无眼睛引号图标、独立艺术字标及本地 STIXGeneral Italic。启动页仅显示 Typair 与英文 Already here, before you finish.，业务中文继续保留。原图与参考永久保存于 artifacts/branding/source，可复现矢量素材位于 artifacts/branding/shared。

- 0–2000ms：按阅读顺序逐字显现，完整文字预留占位；2000–2500ms：所有品牌内容整体渐隐，随后移除启动层并恢复业务交互。
- Web 启动层独立于 #app 重绘，账号恢复与动画并行；慢网继续等待，非401错误保留凭据并可重试。字体有120ms有界就绪选择，慢字体该次启动使用稳定系统回退。字标按498:176固定占位。
- 原生单进程时钟、尺寸就绪门控、生命周期清理；系统启动窗白底透明占位，由应用首帧直接显示设计布局。
- SQLite 路径、浏览器会话及草稿键、bundleName、原生设置键与签名身份均保留。原生原有登录令牌仅驻留进程内，本次不改变持久化语义。

已实际通过：后端23项、聊天浏览器18组、社交浏览器18组、体验专项9组、品牌浏览器11组，原生控制器/启动时钟9项。品牌实测rAF时间、截图和真实录屏见 artifacts/branding/verification.json、timeline.json、typair-splash-final.png、typair-startup.webm。品牌浏览器覆盖4尺寸、登录/未登录、慢网/失败恢复、减少动态、误触焦点、资源异常、字体与字标延迟3.2秒、页面生命周期及双客户端。网页pagehide/pageshow为浏览器事件模拟，并非物理操作系统挂起。

历史初版阶段鸿蒙真实编译与已有签名打包通过，当时 hdc list targets 返回 [Empty]，未执行品牌版真机安装。该限制已由上方 V4 真机覆盖升级与启动视觉证据更新；初版测试和旧安装记录本身不能替代最新验收。
