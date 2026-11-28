# chat-ing 本地协议（v1）

0.2 社交升级继续兼容下述实时聊天接口。新增资料、媒体、动态、八类互动、引用、通知和未读协议见 [SOCIAL-PROTOCOL.md](SOCIAL-PROTOCOL.md)；新旧客户端共享同一数据库与身份体系。

0.2.17 起，双人房间协议以 [PRIVATE-ROOMS.md](PRIVATE-ROOMS.md) 为准；房间与好友共用消息接口，但房间全部内容存放在独立内存数据库，结束后不可访问。

API 前缀 `/api`，JSON 请求。成功响应 `{ "data": ... }`；失败响应 `{ "error": { "code": "...", "message": "中文说明" } }`。除注册/登录/健康检查外使用 `Authorization: Bearer <token>`。ID 均为字符串，时间均为 ISO 8601。

## 数据

- User: `{ id, username, nickname, avatar, animations }`。avatar 是头像文字/emoji，animations 是布尔值。
- Message: `{ id, conversationId, senderId, clientMessageId, text, createdAt, sequence }`。`sequence:number` 是既有 SQLite `messages.seq` 的持久递增序号，用于可靠排序；并非会话内连续编号，不能用它替代字符串消息 ID。HTTP、搜索、会话最后消息和 `message.created` 中的 Message 均包含此字段。旧客户端可忽略新增字段；引用扩展见社交协议。
- Conversation: `{ id, type: "friend"|"room", title, status: "active"|"ended", peer: User|null, inviteCode: string|null, lastMessage: Message|null, createdAt }`。
- FriendRequest: `{ id, from: User, to: User, status, createdAt }`。

## HTTP

| 方法 | 路径 | 请求 | data 响应 |
|---|---|---|---|
| GET | /health | | `{ ok, version }` |
| POST | /auth/register | `{username,password,nickname}` | `{token,user}` |
| POST | /auth/login | `{username,password}` | `{token,user}` |
| POST | /auth/logout | | `{ok:true}` |
| GET | /me | | User |
| PATCH | /me | `{nickname?,avatar?,animations?}` | User |
| POST | /me | 同 PATCH，供较低 API 版本原生 HTTP 客户端兼容 | User |
| GET | /bootstrap | | `{user,friends:User[],requests:{incoming:FriendRequest[],outgoing:FriendRequest[]},conversations:Conversation[]}` |
| GET | /users?query= | 完整 Typair ID，忽略字母大小写 | `User[]`，最多一条 |
| POST | /friends/requests | `{userId}` | FriendRequest |
| POST | /friends/requests/:id/accept | `{}` | `{ok:true}` |
| POST | /friends/requests/:id/reject | `{}` | `{ok:true}` |
| POST | /conversations/friend | `{userId}` | Conversation |
| POST | /rooms | `{alias?,privacyVersion:1}` | 临时 Conversation |
| POST | /rooms/join | `{inviteCode,alias?,privacyVersion:1}` | 待确认 Conversation |
| POST | /conversations/:id/admission | `{requestId,accepted}` | 房主确认后的 Conversation |
| GET | /conversations/:id | | `{conversation,lastMessages:Message[]}`（各发送者最后一条正式消息） |
| GET | /conversations/:id/messages?limit=&before=&after=&around= | | `{messages:Message[],hasMore:boolean,hasNewer:boolean,targetMessageId:string|null}`（sequence 升序；三个方向参数互斥，详见下文） |
| POST | /conversations/:id/messages | `{text,clientMessageId,clientId?,draftRevision?}` | Message（相同发送者与 clientMessageId 重试返回原消息） |
| POST | /conversations/:id/end | `{}` | `{ok:true,conversationId,status:"ended"}` |
| POST | /presence | `{clientId,conversationId:string|null,view:"live"|"history"|"away",revision?:number}` | `{peerPresent,bothPresent}` |
| POST | /conversations/:id/draft | `{clientId,text,revision:number}` | `{accepted:boolean,revision:number}` |

## 实时事件（SSE）

`GET /events?clientId=<设备/页面唯一ID>`，使用 Authorization 头。保持连接，客户端解析 SSE 的 data 字段中的 JSON `{type,data,eventId?}`。连接可用后，客户端报告当前 presence；连接断开时撤销其在场状态。重连后重新 bootstrap、查询当前会话最后消息、上报 presence 和本地草稿。未发送草稿仅存在内存中。SSE 是失效通知流，不承诺补发离线期间事件；重连还必须主动失效引用、社交正文和私有媒体，按当前权限重新读取，不能仅等待下一次 `social.changed`。

- `connected`: `{clientId}`。
- `state.changed`: `{}`，重新加载 bootstrap。
- `presence.changed`: `{conversationId,peerPresent,bothPresent}`，根据接收账号计算。
- `draft.changed`: `{conversationId,userId,text,revision,clientId}`，仅发送给同一主聊天页中的另一参与者。
- `draft.cleared`: `{conversationId,userId}`，清除该参与者的临时展示，回退到其最后正式消息。
- `message.created`: `{message:Message}`，客户端按消息 ID 去重后播放一次反馈。重载历史不播放动画。
- `room.ended`: `{conversationId}`。

## 客户端约定

账号 token 优先使用每个浏览器标签隔离的 sessionStorage，支持两个窗口/两个标签用不同账号。每个客户端有不同 clientId。草稿在会话之间隔离，revision 单调递增。进入历史、document hidden、退出登录、离开页面须上报离开主聊天页。断线时不宣称双方实时在场。点击发送后将原句存为独立快照，编辑区立即开始下一句；上一句只读显示状态与全文入口，迟到回执不覆盖新草稿。正式消息提交携带 clientMessageId，失败重试复用 ID。

邀请码为六位数字。房间一经绑定两人，第三人不得加入。房主确认第二人加入后邀请码即失效。房间结束后，所有正文、附件、搜索、草稿、回应与历史接口撤权，不保留只读历史。

## 历史窗口、搜索定位与兼容

每页默认 50 条，`limit` 必须是 1–100 的整数。`before`、`after`、`around` 均传正式消息的字符串 `id`，只允许选择一个；多方向返回 HTTP 400 `VALIDATION`。先检查会话成员资格，再解析该会话内游标；不存在、空游标或另一会话的消息 ID 返回 HTTP 400 `CURSOR_INVALID`，不能借定位读取其他会话。

| 查询 | 返回窗口 | 分页标记 |
|---|---|---|
| 不带方向 | 最新至多 limit 条，sequence 升序 | hasMore 表示还有更早记录；hasNewer=false；targetMessageId=null |
| before=id | 严格早于游标的最近一页，升序，不包含游标 | hasMore 表示此页前还有记录；hasNewer=true（游标本身仍在后方）；targetMessageId=null |
| after=id | 严格晚于游标的最近一页，升序，不包含游标 | hasNewer 表示此页后还有记录；hasMore=true（游标本身在前方）；targetMessageId=null |
| around=id | 必含目标，总数至多 limit；前后尽量均分，一侧不足时另一侧补齐 | hasMore/hasNewer 分别表示窗口前/后仍有记录；targetMessageId 必须等于目标 ID |

前向/后向合并时按 ID 去重、按 `sequence` 排序；向前加载只更新合并窗口的 `hasMore`，向后加载只更新 `hasNewer`。当旧命中之后仍有未加载记录时，新 SSE 消息不能直接拼接成假连续窗口，也不能据此把尚未读到的后续消息全部标为已读。

Web 与原生点正式消息搜索结果时，保留查询词并请求 around 窗口，再定位和高亮目标；返回继续查看搜索结果，不必先进入实时聊天。客户端必须同时验证 `targetMessageId` 和窗口确实含有目标。运行中的旧服务可能忽略新查询参数，仍返回最新页；此时应显示“当前服务尚不支持消息定位，请重启本地服务后重试。”，不能把请求成功等同于定位成功。服务版本号未用于能力推断；旧的普通/before 客户端仍可使用新服务。

## 退出与本地状态

退出先使用退出前的 Bearer 发起 `/auth/logout`，同时关闭 SSE、提升账号/导航世代，立即清除当前客户端的身份、实时草稿、聊天展示和私有图片；本地清理不等待网络回执。换账号后，旧请求或退出回执不得修改新账号页面。

本地清除与远端 token 撤销是两个结果。只有服务端成功响应能证明 token 已撤销；断网或超时不应宣称远端撤销成功，也不恢复本地登录。Web 分别反馈“已退出此设备，正在撤销服务端会话”以及远端成功或不可达状态；原生立即回到本地未登录状态并等待撤销请求，页面退出本身不代表远端撤销已确认。未能撤销的远端 token 仍受原有会话有效期约束。

## 验证与顺序约束

- 用户名为 3–32 位 ASCII 字母、数字、点、短横线或下划线，忽略大小写；密码 8–128 字符；昵称 1–32 字符；头像为 1–16 字符的文字或 emoji。文本和草稿上限为 4000 个 UTF-16 代码单元（与浏览器 maxlength 一致）。正式消息不允许全空白，草稿允许空字符串。单个 JSON 请求上限 64 KiB。
- 所有请求以 `Content-Type: application/json` 发送 JSON 对象；GET 无请求体。所有 ID 作为字符串使用。`GET /health` 和 `GET /api/health` 当前均返回 `{data:{ok:true,name:"chat-ing",version:"0.2.0"}}`；历史 v1 服务版本为 0.1.0，接口 name 保留兼容值。
- 必须先完成 `/events` 连接并收到 `connected`，再上报该 `clientId` 的 presence。SSE 连接仅代表网络连接；在场租约 45 秒，客户端在前台每 15 秒续报当前 view，后台报告 away。无续报会撤销在场状态，避免断网留下虚假在线。后台不得续报 live。
- presence 的可选 `revision` 为客户端单调递增的安全整数。小于服务端已接收版本的页面状态会被忽略。推荐初值使用当前时间戳，随后递增。每次重连重新报告正确页面状态。
- 草稿 revision 在每个客户端、每个会话内单调递增；小于或等于已接收版本会返回 `accepted:false`。连接重建后保留短期内存版本门槛、清除草稿文本；一小时无连接会回收这些临时版本记录。服务重启后草稿及版本记录均清空。
- 发送携带可选的 `clientId` 与 `draftRevision` 时，两者必须同时提供。客户端发送前递增草稿版本并将其作为 `draftRevision`。消息落库时服务端同时将对应草稿版本推进到该值，拒绝此前延迟到达的草稿，避免已说完的内容又变回输入状态。下一句话的版本需要更大。
- `clientMessageId` 在同一发送者下唯一。重试必须保留相同会话和文本，否则返回 `IDEMPOTENCY_CONFLICT`。重试已保存的消息返回原消息，不再次广播；房间结束后所有重试也被拒绝，不返回旧消息。好友消息仍沿用持久幂等语义。
- 历史记录顺序由既有 SQLite 自增序号保证，不依赖毫秒时间是否重复；before 使用最早 ID、after 使用最晚 ID 继续取页，around 用于搜索上下文。暴露 sequence 不修改消息 ID、时间或原记录。
- 任何参与者都能结束临时房间。邀请码最长10分钟，第二人通过确认即失效；双方通过当前有效房间入口恢复，结束后无法恢复。
- 服务端仅在内存中处理草稿，不将草稿、请求正文或 token 写入日志。账号和好友正式消息存入长期SQLite；新房间及其内容仅存在独立内存SQLite。账号密码使用带随机盐的 scrypt；服务端仅保存会话 token 的 SHA-256 摘要，会话有效期 30 天。
- 本地开发服务默认 `0.0.0.0:4317`，允许开发期跨域请求；生产发布前需配置 HTTPS、正式域名、访问控制、速率与容量限制、运维备份及合规流程。`DATA_DIR` 指定数据库目录（兼容 `CHAT_ING_DATA_DIR`），未设置时使用项目下 `data`。

## 连续发送的草稿边界

0.2.25 的发送 HTTP 回执和 `message.created` 可携带 `Message.draftFence: {clientId,revision}`，对应请求中的 `clientId` 与 `draftRevision`。仅清理该客户端不高于此版本的草稿；其他客户端或更高版本的实时草稿继续显示。该边界不持久化，历史查询无需携带。旧的无边界提交保留既有清理行为。队列与恢复约定见 [连续书写](CONTINUOUS-SEND.md)。
