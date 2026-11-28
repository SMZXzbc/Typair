# 账号状态与头像标记

沿用 `artifacts/settings-design/20261018/design-brief.md` 已确认的设置入口，在「我的状态」切换在线、隐身、勿扰。Web 和 HarmonyOS 共用 `POST /api/social/profile` 的 `presenceMode: online | invisible | dnd`，保存在原 `social_profiles.data` JSON；旧账号默认在线，无需重建数据库。原先 `status.availability` 仍为独立的聊天意愿字段。

服务端将账号模式、当前连接及 `visibility.online` 可见范围合并后，按访问者返回 `User.presence: online | dnd | null`。消息和联系人列表只读取这一份结果。在线为 `#3E927C`，勿扰为 `#B56C78`，头像右下方圆点带暖纸色边框；隐身、离线或无权查看均不显示标记。原始模式只返回给账号本人，好友无法从返回字段区分隐身与离线。个人页及会话 `peerOnline` 也遵守此规则。

好友切换状态、连接断开或重新连接后，`profile.changed` 触发两端重新读取，旧标记先撤下；过期的列表读取不会恢复旧状态。临时房间不显示账号状态点。主动进入同页、共享文字的在场反馈仍按房间/会话规则工作，隐身不会阻止收发消息。

HarmonyOS 隐身、勿扰会关闭好友前台系统消息提醒，清除已排队提醒，并持久化关闭偏好。提醒开关在这两个模式下不可开启；切回在线后需用户手动开启。尚未实现关闭应用后的推送，不将此功能描述为后台推送。

验证：服务端覆盖模式持久化、可见范围、断线重连、隐身发消息和字段隔离；真实原生控制器覆盖跨端同步、提醒暂停及迟到响应；浏览器专项脚本 `scripts/verify-account-presence.mjs` 生成实际页面截图。相关输出见 `artifacts/account-presence/20261018/`。
