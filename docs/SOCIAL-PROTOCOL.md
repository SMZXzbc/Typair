> 历史设计存档：动态功能已从 0.2.1 移除。下文供未来重新开发参考，当前功能以 MOBILE-REFINEMENT.md 为准。

# chat-ing 社交升级协议 v2（共享实现合同）

沿用 `/api`、Bearer、`{data}`/`{error:{code,message}}`。所有变更用 POST，兼容原生 API12。原聊天接口保持兼容。下面为三端共同合同；更改形状须先同步各端。

## 资料与媒体

User 增加 `avatarMediaId:string`（无图片为空），旧 avatar emoji 保留。Conversation 增加 `unreadCount:number`。

Profile：`{user:User,avatarMediaId:string,coverMediaId:string,gender:string,age:number|null,bio:string,interests:string[],chatPreferences:string,status:{text:string,availability:string,expiresAt:string|null},visibility:{gender:string,age:string,bio:string,interests:string,chatPreferences:string,status:string,topics:string,cover:string,online:string},topics:Topic[],online:boolean|null,isFriend:boolean}`。
Topic：`{id:string,text:string}`，最多3个，数组顺序为显示顺序。visibility 值 `public|friends|self`；默认除基础身份外 friends，禁止返回被隐藏原始值。availability `available|slow|busy|dnd` 表达意愿；online 为服务连接状态，聊天页在场沿用旧协议。

- GET `/social/profiles/:userId` → Profile（按访问者裁剪）。
- POST `/social/profile`，body 为可更新 Profile 字段（nickname/avatar/animations 也支持）；返回自己的完整 Profile。topics 更新是整组替换，空 id 由服务端生成。
- POST `/social/media?purpose=avatar|cover|post`，Bearer + Content-Type `image/png|image/jpeg|image/webp`，body 原始二进制，不放进普通 JSON。→ `{id,mime,width,height,size}`。上限8MiB，像素上限1600万；以真实解码验证，并移除不需要的元数据。
- GET `/social/media/:id` → 授权二进制。未挂接媒体仅本人可访问；头像供登录用户识别，封面遵守资料范围，其他媒体必须可访问所属帖子或双人候选稿。客户端使用授权读取/私有缓存，不用公开直链。

## 动态模型

Audience：`{mode:"friends"|"selected"|"self",userIds:string[]}`。selected 必须从作者好友中选择；共同回忆的扩展受众必须经两位作者确认，默认仅作者两人可见。

Post：`{id,kind,author:User,coauthor:User|null,text,mediaIds:string[],audience:Audience,createdAt,updatedAt,version:number,status,expiresAt:string|null,canEdit:boolean,canReply:boolean,myReaction:string,reactions:Reaction[],comments:Comment[],commentCount:number,options:PollOption[],myVote:string,entries:Entry[],items:WeeklyItem[],week:string,memory:MemoryState|null}`。显式按评论分页读取详情时，额外返回 `commentsHasMore:boolean`、`commentsNextCursor:string|null`；旧详情形状仍兼容。

- kind `moment|available|poll|chain|memory|weekly`。
- status：普通/周记 `published`；愿聊/投票/接龙 `active|closed`；共忆 `draft|published|withdrawn`。
- version 为内容/受众版本；评论、轻回应、确认不增加内容版本。内容变更增加版本并清空共同确认。
- Reaction：`{user:User,value:string}`，仅作者可见回应人明细，其他人只返回 myReaction、reactions=[]；没有公开人气计数。value `hug|happy|same|more|idea`，空字符串取消。
- Comment：`{id,user:User,text,createdAt}`，可见范围跟随帖子。
- PollOption：`{id,label,votes:number,voters:User[]}`，voters 仅作者可见。已有投票后冻结问题正文和选项，仍可改受众/结束时间。
- Entry：`{id,user:User,text,mediaIds:string[],createdAt,updatedAt}`，接龙每人一条；共忆每作者一条投稿。
- WeeklyItem：`{id,text,mediaId:string}`，恰好3项，每项至少有文字或图片。week 为 ISO 周标签，按发布者提供的时区（默认 Asia/Shanghai）计算/校验。
- MemoryState：`{accepted:boolean,confirmedUserIds:string[]}`，发起时 coauthor 需先接受；确认针对当前 version；两人确认后显式 publish 才公开。withdraw 对双方生效，私有候选内容保留，正式聊天不动。

## 动态 API

- GET `/social/feed?before=<postId>&limit=20&authorId=<optional>&summary=1` → `{posts:Post[],hasMore:boolean,nextCursor:string|null}`。稳定序号分页；authorId 包括其共同作者内容。仅返回访问者可见内容，私人共忆候选两位作者可见。`summary=1` 为显式轻量模式：每条 `comments=[]`，仍返回真实 `commentCount`，其余既有字段和权限语义不变；未指定时兼容原列表模型，不把轻量模式的空数组解释为没有评论。Web、原生列表已使用此模式。
- GET `/social/posts/:id?commentsLimit=30` → Post。显式指定 `commentsLimit` 时返回最近一页评论（升序），并增加 `commentsHasMore` 与 `commentsNextCursor`。未指定时兼容原接口，仍返回最早至多 500 条评论及真实总数，不新增分页标记。
- GET `/social/posts/:id/comments?before=<commentId>&limit=30` → `{comments:Comment[],hasMore:boolean,nextCursor:string|null,commentCount:number}`。不带 before 取最新评论；before 取严格早于该评论的最近一页，仍按持久序号升序返回。每次重新检查帖子受众；游标只可属于本帖子，不存在/空/错帖游标返回 HTTP 400 `CURSOR_INVALID`。`nextCursor` 为当前页最早评论 ID，空页才为 null；有非空 cursor 不代表一定还有更早评论，应同时检查 hasMore。详情 commentsNextCursor 与此含义相同。
- POST `/social/posts` → Post，body `{kind,text,mediaIds?,audience,expiresAt?,options?:string[],coauthorId?,contribution?:{text,mediaIds},items?:WeeklyItem[],week?,timeZone?,clientMutationId}`。
- POST `/social/posts/:id/edit` → Post，body 可选 `{text,mediaIds,audience,expiresAt,options,items,contribution:{text,mediaIds},version,clientMutationId}`。共忆 contribution 只改本人的投稿；受众/标题变更使双方重新确认。版本冲突409。
- POST `/social/posts/:id/delete` → `{ok:true}`。本人普通内容删除；共忆只允许撤回共同发布，不单方永久删除他人投稿。
- POST `/social/posts/:id/actions` → ActionResult。

ActionResult：`{post:Post|null,invitation:Invitation|null,conversation:Conversation|null,ok:boolean}`。

actions body 包含 `{action,clientMutationId,...}`：
- `react`：`{value}`。
- `comment`：`{text}`；`delete-comment`：`{commentId}`（本人评论或帖子作者）。
- `vote`：`{optionId}`，每人一票可改；理由通过明确的私下接话入口另行正式发送。
- `entry`：`{text,mediaIds,version?}`，自己的接龙投稿新增/替换；`delete-entry` 删除自己的投稿。共同回忆的这两个动作必须带当前 `version`，接龙无需；也可用 `/edit` 的 contribution 更新自己的共同投稿。
- `close`：作者结束愿聊/投票/接龙。
- `invite`：访问者对愿聊卡发起聊天邀请。
- `accept-memory`：共同作者接受共忆邀请。
- `confirm`：`{version}`，共同作者确认当前内容/受众，版本不匹配409。
- `publish`：`{version}`，共忆须两人同版本确认。
- `withdraw`：任何一位作者撤回共忆公开展示。

创建/评论/邀请使用 clientMutationId 防重复；投票/回应/投稿另有账号唯一约束。所有动作重新检查当前权限、结束/到期和版本，防止读取请求体期间状态变化绕过限制。

`commentsLimit` 与评论页 `limit` 均为 1–100 的整数；独立评论页默认 30。分页、删除和新评论以服务端持久序号为准，不用 createdAt 判断先后。详情/评论请求必须受账号、导航、权限与请求世代保护：权限收窄、离开详情或换号后，迟到页不能回填。刷新应重新鉴权读者已经主动展开的窗口，不用旧对象保留已删评论，也不能无条件把展开窗口缩回默认页。提交评论或投稿后，只清除仍匹配提交快照的输入，保留请求期间继续编辑的新稿。

## 邀请、通知、搜索、未读

Invitation：`{id,postId,from:User,to:User,status:"pending"|"accepted"|"ignored"|"cancelled"|"expired",expiresAt,createdAt,conversationId:string|null}`。

- GET `/social/invitations` → `{incoming:Invitation[],outgoing:Invitation[]}`。
- POST `/social/invitations/:id/actions` body `{action:"accept"|"ignore"|"cancel",clientMutationId}` → ActionResult；accept 创建/取得正常好友会话但不自动跳转。忽略不向发起人发送拒绝通知。
- GET `/social/notifications?before=&limit=30` → `{notifications:Notification[],hasMore:boolean,nextCursor:string|null,unreadCount:number}`。
- POST `/social/notifications/read` body `{ids?:string[]}`（空为全部）→ `{ok:true}`。
- GET `/social/summary` → `{unreadNotifications:number,unreadMessages:number}`。
- POST `/social/conversations/:id/read` body `{messageId?:string}` → `{ok:true}`，成员校验后持久化游标。
- GET `/social/search?query=` → `{users:User[],conversations:Conversation[],messages:Message[]}`，不搜草稿、尊重成员范围。Message 包含持久 `sequence`；点命中后按原聊天协议的 around 窗口定位，不只打开最新历史页。旧服务能力检查和定位失败提示见 [PROTOCOL.md](PROTOCOL.md)。

Notification：`{id,type,text,createdAt,read:boolean,postId:string|null,invitationId:string|null,conversationId:string|null,profileId:string|null}`。失去来源权限后不返回受限通知正文/附件（可省略该条）。

## 私下引用

原 POST `/conversations/:id/messages` 增加可选 `reference:{type:"post"|"topic",id:string,itemId?:string}`。必须由真实发送点击正式提交，只有好友会话/合法既有房间成员可发送，且来源属于对方、当前可读；不创建绕过好友的会话。

Message 增加可选 resolved reference：`{type,id,itemId,available:boolean,label:string,text:string,mediaIds:string[]}`。只提交 locator，服务端每次读取/事件按接收者权限解析；来源消失后 available=false、敏感字段清空。周三事 itemId 限定所引用项。旧消息不带 reference 仍正常。

## 实时与缓存

新增 SSE `social.changed`，data 为空对象，用作相关用户的失效通知；重取资料/feed/invitations/notifications/summary，内容重新鉴权。权限收窄可向旧受众发空失效事件清除缓存，不能附受限正文。旧聊天 events 保持兼容。

SSE 不保证补发断线期间的失效事件。Web 与原生在 connected/重连时均主动提升社交内容权限世代，先移除旧正文、私图和已解析引用，再按当前权限查询；仅重新 bootstrap 或等待下一条社交事件不足以恢复授权边界。历史请求、会话最后消息缓存和迟到发送回执也受此世代约束，离开历史期间收到失效通知仍不能让旧授权响应恢复引用。

私图通过 Bearer 二进制读取，缓存只属于当前客户端账号。Web 失效/退出时移除图片 src、关闭大图、撤销私有 blob URL 并取消在途读取；原生清空展示绑定与 PixelMap 缓存引用，已解码但世代过期的迟到像素结果应丢弃/释放。清理展示不删除服务端媒体记录。缓存要有数量边界，并保护当前可见图片，避免淘汰后留下损坏占位。关闭大图、撤权、换号及重连之后，迟到响应不得重新显示旧图片。单图不需要翻页控制，多图切换仍需校验当前账号和显示请求。

所有刷新使用账号 epoch、请求/导航及内容权限版本保护；旧快照不能复活删除内容或覆盖新的变更。资料和动态刷新不能销毁正在输入的表单或 IME。离开 live 到 feed/profile 必须上报 away。退出应立即清除客户端身份与私图，不等待远端撤销；服务端成功回执与仅完成本地清理需区分，详见原聊天协议。

## 服务端默认值、限制与持久化

- 资料：昵称32、文字头像16、性别20、签名200、聊天偏好60、状态100、每个话题100字符。最多3个话题。兴趣最多5个，每项20字符。年龄可空，填入范围1至130。超限的旧资料可原样保留，修改时按新上限保存。
- 动态正文4000、评论1000、投稿2000、周记每项1000字符；普通动态最多9图，接龙每人一图。所有长度按UTF-16代码单元计。
- 投票2至4项，每项100字符；已有投票后正文与选项冻结。投票人明细只对作者可见。
- 周记恰好三项；默认 Asia/Shanghai，默认计算当前ISO周，支持显式YYYY-W01格式的回顾周次。响应增加 `timeZone` 便于客户端说明。
- 愿聊卡必须填写未来结束时间。邀请有效期跟随卡片，忽略只对接收方显示ignored，对发起方持续显示pending至到期，且不发送拒绝通知。每位好友在每张愿聊卡上至多一条邀请，取消后可对新卡发起。
- 共同回忆发布需要接受邀请、双方各一份投稿、双方确认同一内容版本及受众。指定受众为双方共同好友，friends范围也只向双方共同好友展示。修改已发布回忆立即回到draft并清除确认；withdraw保留两人的私有候选稿。重复确认不增加内容版本。
- 默认feed20、通知30条，最大100；稳定SQLite自增序号分页。旧详情未带 commentsLimit 时仍返回最早至多500条；新列表 summary=1 不带评论，详情和独立评论页按显式有界窗口读取，始终提供真实 commentCount。搜索最多返回100条正式消息。
- 媒体为SQLite BLOB，使用sharp真正解码并重新编码PNG/JPEG/WebP，去除EXIF等元数据；仅支持单帧，上传与处理后均最多8MiB，最多1600万像素。无公开媒体静态目录或查询串token。
- 老库首次升级前自动在同目录 `backups/pre-social-v2-*.sqlite` 创建SQLite一致快照，包含WAL提交。全部v2迁移为加表及messages.reference_json加列。原users、friendships、conversations、messages记录保留。新库无需旧库备份；后续重启不重复迁移备份。媒体、游标及通知随数据库一致备份。
- 2026-10-16 查询优化复用既有 messages.seq，并以 `CREATE INDEX IF NOT EXISTS social_comments_post_order ON social_comments(post_id,seq)` 补充评论复合索引。升级已有 v2 库仅增加缺失索引，不重建业务表、不改写或重新编号既有消息/评论、不清除用户记录；schema 仍为 v2。动态查询在数据库按受众/作者/稳定游标过滤后限制候选页，再沿用详情权限校验，不通过先取所有候选到内存来绕过分页。运行中的旧服务不会因文件更新自动获得接口，需重启相应服务进程后生效。
- `clientMutationId` 在账号下唯一，重试相同语义返回当前授权模型；若用于不同内容返回409。发帖、评论、编辑、邀请应携带稳定ID，失败重试复用。回应、投票、接龙另受账号唯一约束。
- POST `/social/posts/:id/update` 是 `/edit` 的兼容别名；客户端统一使用 `/edit`。
- 当前仅提供真实应用内通知与未读恢复，未接入系统外推送服务。
- 在线服务每秒处理愿聊/投票/接龙及资料状态到期，持久化结束状态，广播空失效事件让两端自行重新鉴权读取；个人编辑草稿不会进入这些事件。

## 历史后端验收记录

此前的 v2 升级曾实际运行 `node --test tests/app.test.mjs tests/social.test.mjs`，19/19通过（原聊天9项，社交10项）。这是历史记录，不是 2026-10-16 本轮新增查询、客户端和竞态测试的最新数量。该历史社交验收使用隔离内存/临时SQLite、真实HTTP/SSE和真实sharp解码，覆盖资料逐项裁剪/过期、媒体撤权、动态序号分页、引用按接收者解析、评论/回应幂等、投票冻结、流式请求期间关闭接龙、邀请忽略隐私/接受/取消/过期、共同回忆双确认及编辑撤回、正式消息搜索/未读、v1备份及重启媒体持久化、到期后台持久化与主动空SSE事件。

本轮最终全量结果以 `docs/VERIFICATION.md`、`docs/AUTONOMOUS-REPORT.md` 与 `artifacts/autonomous/20261016T000208+0800/` 的对应日志为准；后端、浏览器、控制器、SDK 编译和设备操作需分别判断，不能互相替代。
