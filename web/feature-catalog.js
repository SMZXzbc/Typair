// Current, reachable product features, reviewed against Web, ArkUI and server sources.
// Archived designs and compatibility-only endpoints are listed separately below.
export const REVIEW = { version: '0.2.30', date: '2026-10-29', basis: '本地源码与项目交付记录', liveCloudVerified: false };

const feature = (id, title, summary, entry, sources, extra = {}) => ({ id, title, summary, entry, sources, platform: 'both', status: 'available', ...extra });

export const MODULES = [
  { id: 'writing', number: '01', title: '同页书写', subtitle: '看见一句话正在发生', icon: 'pen', color: 'purple', demo: 'writing', features: [
    feature('live-draft', '双人实时输入', '双方在同一实时聊天页、处于前台且共享开启时，文字的输入、修改与删除会同步给彼此。', '消息 / 联系人 → 打开聊天', ['web/app.js', 'server/app.mjs', 'harmony/entry/src/main/ets/model/ChatStore.ets'], { note: '进入历史、后台、断线或离页会暂停共享；未发送文字仅在运行内存暂存。' }),
    feature('real-caret', '真实光标与选字', '同步真实插入位置与选字范围，能看见对方正在修改哪里。', '实时聊天 → 移动光标或选择文字', ['web/marked-writing.js', 'web/writing-core.js', 'harmony/entry/src/main/ets/pages/ChatWritingText.ets']),
    feature('ime', '中文输入法保护', '拼音与候选组词先留在本机，确认后的中文才对外同步。', '实时聊天 → 使用系统输入法', ['web/app.js', 'harmony/entry/src/main/ets/pages/ChatPanel.ets']),
    feature('private-draft', '自己先写 / 恢复共享', '可主动关闭草稿共享，正式发送后对方才看见这句话；好友与临时房间都支持。', '实时聊天 → 自己先写', ['web/chat-ui.js', 'server/app.mjs', 'docs/PRIVACY-AND-STORE.md']),
    feature('highlight', '三色荧光笔', '为选中文字添加淡黄、浅紫或浅绿标记，实时同步并保留到正式消息。', '实时聊天 → 笔尖 → 选择荧光笔', ['web/text-marks.js', 'web/chat-ui.js', 'harmony/entry/src/main/ets/pages/ChatPanel.ets']),
    feature('text-decoration', '划线、圈词与主动划掉', '手绘下划线、圈词和删除线表达语气；划掉后可直接在原文后续写。', '选中文字 → 文字画笔', ['web/text-marks.js', 'web/marked-writing.js', 'docs/WRITING-TOOLS.md']),
    feature('mark-undo', '局部清除与画笔撤销', '清除选中区域的记号，或撤销画笔操作；改动正文后重置旧范围的撤销记录。', '文字画笔 → 清除 / 撤销', ['web/chat-ui.js', 'harmony/entry/src/main/ets/model/TextMarks.ets']),
    feature('writing-style', '三种字迹与三种墨色', '温柔手写、清晰黑体、书页宋体；搭配墨紫、雾蓝、暖灰，字迹随书写展示。', '聊天底部笔尖 → 字迹与阅读（Aa）', ['web/chat-ui.js', 'web/writing-core.js', 'harmony/entry/src/main/ets/model/WritingCore.ets']),
    feature('reader-font', '个人阅读字体', '保留彼此字迹，或只在自己这边统一为黑体、手写、宋体；字体随应用内置。', '字迹与阅读 → 我这边的阅读字体', ['web/chat-ui.js', 'web/assets/fonts/font-manifest.json']),
    feature('continuous-send', '发送后立即写下一句', '发送内容成为独立快照，输入区立即清空供下一句书写，焦点和新稿不被旧回执覆盖。', '实时聊天 → 发送 → 继续输入', ['web/continuous-send.js', 'web/app.js', 'docs/CONTINUOUS-SEND.md']),
    feature('outgoing-queue', '发送队列与独立重试', '每个会话最多保留 8 句待发送内容，顺序提交；失败或未确认时可复用原消息标识重试。发送成功的消息可在聊天记录回看。', '待发消息 → 状态 / 重试 / 编辑', ['web/app.js', 'harmony/entry/src/main/ets/pages/SentencePreview.ets'], { note: '明确失败时可暂存新稿再修订旧句；队列与暂存内容只在本次运行内保留。' }),
    feature('multiline', '双区独立滚动与展开阅读', '双方纸页比例稳定，多行各自滚动；上翻暂停跟随，点击“有新内容”恢复，支持主动展开。', '实时纸页 → 滚动 / 展开阅读', ['web/chat-ui.js', 'web/writing.css', 'harmony/entry/src/main/ets/pages/ChatPanel.ets'])
  ] },
  { id: 'history', number: '02', title: '消息与记录', subtitle: '说完的话，留下来', icon: 'message', color: 'blue', demo: 'history', features: [
    feature('conversation-list', '消息列表与未读数', '展示好友头像、名称、最近一条正式消息、时间与未读；草稿不进入会话摘要。', '底部导航 → 消息', ['web/app.js', 'harmony/entry/src/main/ets/pages/HomeLists.ets']),
    feature('global-search', '按名称筛选聊天', '按列表显示的聊天名称查找已有会话，支持部分匹配，清空搜索后恢复列表。', '消息 → 搜索聊天名称', ['web/app.js']),
    feature('mark-read', '标为已读 / 未读', '左滑好友会话更改阅读标记，状态在同账号多端同步，迟到回执不会覆盖手动未读。', '消息列表 → 左滑会话', ['web/conversation-swipe.js', 'server/conversation-state.mjs']),
    feature('hide-conversation', '不显示会话', '隐藏列表入口并保留记录；新消息到来会重新出现，也可从联系人或搜索打开。', '消息列表 → 左滑 → 不显示', ['web/app.js', 'server/conversation-state.mjs']),
    feature('delete-conversation', '删除本人可见记录', '确认后清除当前账号可访问的旧记录并移出列表，保留好友关系，之后仍可收到新消息。', '消息列表 → 左滑 → 删除 → 确认', ['server/conversation-state.mjs', 'harmony/entry/src/main/ets/model/ChatStore.ets'], { note: '只改变本人可见边界，不删除对方的消息记录，不等同于双方物理擦除。' }),
    feature('paper-history', '纸页聊天记录', '自己靠右为墨紫，对方靠左为深灰；按日期分隔，同作者短时间连续消息合并姓名，保留字迹与记号。', '聊天页左滑 / ··· → 聊天记录', ['web/history-paper.js', 'web/app.js', 'harmony/entry/src/main/ets/pages/HistoryMessages.ets']),
    feature('history-pages', '双向分页与阅读位置', '查看更早或之后的记录，回到最新；按消息标识稳定排序，加载后保留阅读位置。', '聊天记录 → 查看更早 / 之后记录', ['web/page-history.js', 'server/app.mjs', 'harmony/entry/src/main/ets/model/HistoryPaper.ets']),
    feature('local-search', '会话内搜索与原文定位', '搜索当前会话正式文字及图片、语音、位置、贴纸标签，点命中后查看原消息上下文。', '聊天记录 → 右上角搜索', ['web/chat-ui.js', 'server/chat-features.mjs', 'harmony/entry/src/main/ets/pages/HistorySearch.ets']),
    feature('date-search', '按日期查找', '选择日期后定位到北京时间当天第一条可见的正式消息。', '聊天记录 → 按日期查找', ['web/chat-ui.js', 'web/history-paper.js', 'server/app.mjs']),
    feature('copy-history', '复制正式文字', '好友历史长按可复制文字，贴纸可进入查看与收藏。', '好友聊天记录 → 长按消息', ['web/chat-ui.js', 'harmony/entry/src/main/ets/pages/HistoryEntry.ets'], { note: '临时房间不提供应用内复制或收藏入口；当前版本已移除回复、回应菜单。' }),
    feature('navigation', '手势导航与来源返回', '消息与联系人之间滑动切页；聊天左滑进历史，右滑回实际来源，未发送草稿跨页面保留。', '列表空白处 / 聊天内容区左右滑动', ['web/home-navigation.js', 'web/chat-navigation.js', 'harmony/entry/src/main/ets/model/ChatNavigation.ets'])
  ] },
  { id: 'stickers', number: '03', title: '表情与星光', subtitle: '把一点心情递过去', icon: 'spark', color: 'pink', demo: 'stickers', features: [
    feature('original-stickers', '48 个小引号原创表情', '软糯果冻与手绘涂鸦各 24 个，使用随项目内置的透明图片。', '聊天底部 → 表情按钮', ['web/chat-catalog.js', 'harmony/entry/src/main/ets/model/ChatCatalog.ets']),
    feature('sticker-favorites', '预览、收藏与画风偏好', '面板可切换果冻与涂鸦。点按可预览，收藏标记和画风偏好按账号保存。', '点按表情 → 预览 / 收藏', ['web/chat-ui.js', 'server/chat-features.mjs'], { note: '房内不提供收藏入口。' }),
    feature('sticker-caption', '贴纸附言与正式发送', '把贴纸放进编辑区后可以补充文字，点击发送才形成正式记录。', '表情预览 → 使用贴纸 → 发送', ['web/chat-ui.js', 'server/chat-features.mjs']),
    feature('sticker-drag', '拖放贴纸与落点同步', '长按拿起后拖向双方纸页，按落点独立发送；软糯果冻可沿手绘轨迹飞行，草稿保持原样。', '表情面板 → 长按 → 拖到纸页松手', ['web/sticker-drag.js', 'web/sticker-flight.js', 'harmony/entry/src/main/ets/model/StickerDragState.ets']),
    feature('sticker-play', '接住、回送与到达反馈', '在双方同页时接住或回送贴纸，展示已接住、已回送的互动状态。', '同页纸页 → 收到贴纸 → 接住 / 回送', ['web/sticker-play.js', 'web/sticker-reveal.js', 'server/chat-features.mjs']),
    feature('sticker-direct', '从预览直接送出贴纸', '在预览中直接送出一张独立贴纸，不连带提交正在写的文字。', '表情预览 → 直接送出', ['web/chat-ui.js', 'harmony/entry/src/main/ets/pages/ChatPanel.ets']),
    feature('paper-stars', '长按空白送出星光', '双方同页时，在对方纸页空白长按约 0.55 秒，淡紫与暖金星星在双方对应落点出现。', '实时聊天 → 长按对方纸页空白', ['web/paper-stars.js', 'server/same-page.mjs', 'harmony/entry/src/main/ets/pages/PaperStars.ets'], { note: '每人每会话间隔至少 4 秒；不生成消息、未读、足迹或离线补播。' }),
    feature('same-page-invite', '邀请来同页坐一会儿', '向好友发出两分钟有效的邀请；接收方主动选择去同页或私下忽略。', '聊天 ··· → 邀请来同页坐一会儿', ['web/same-page.js', 'server/same-page.mjs'], { note: '只支持好友；同一好友间隔至少 60 秒，10 分钟内最多发 5 次。' }),
    feature('interaction-preferences', '邀请、星光与触感开关', '可关闭邀请自动提醒、收发星光、星光触感及表情触感，仍可主动查看邀请。', '设置 → 同页与星光 / 聊天 → 字迹与阅读', ['web/same-page.js', 'web/chat-ui.js', 'harmony/entry/src/main/ets/pages/SamePagePanel.ets']),
    feature('sentence-challenge', '双人扩写 50 关', '双方轮流补 1～2 个汉字，达到 30 字即可通关。已通关的关卡可以邀请重玩，每次完成的作品都会保存。扩写页可以收发普通聊天消息。', '实时聊天 → 一起扩写 / 关卡 / 通关记录', ['web/sentence-challenge.js', 'server/sentence-challenge.mjs', 'harmony/entry/src/main/ets/pages/SentenceChallengePanel.ets'], {note:'好友会话保留共同进度和作品，临时房间结束后清理。'})
  ] },
  { id: 'media', number: '04', title: '图片、语音与位置', subtitle: '文字以外，也能分享', icon: 'image', color: 'green', demo: 'media', features: [
    feature('images', '选择图片与拍摄', '加号工具提供图片与拍摄，先本地预览再确认发送，单条图片消息最多 9 张。', '聊天底部 ＋ → 图片 / 拍摄', ['web/chat-ui.js', 'harmony/entry/src/main/ets/network/MediaTools.ets'], { note: '图片、相机、麦克风和位置均在主动使用时请求相应系统权限。' }),
    feature('attachment-preview', '附件预览、移除与失败重试', '发送前可查看或移除附件；上传失败可重试，不清空正在书写的内容。', '选择附件 → 编辑区预览', ['web/chat-ui.js', 'harmony/entry/src/main/ets/model/ChatMediaStore.ets']),
    feature('gallery', '大图、缩放与图片切换', '聊天和资料图片支持大图、缩放、切换及重新读取，按权限加载私有图片。', '聊天图片 / 头像 / 背景 → 点击查看', ['web/media-viewer.js', 'harmony/entry/src/main/ets/pages/ZoomImage.ets', 'harmony/entry/src/main/ets/model/ImageCache.ets']),
    feature('voice-record', '最长 60 秒语音', '主动录音，支持结束、试听、取消并确认发送；使用统一的语音格式。', '聊天底部 ＋ → 语音', ['web/voice-recorder.js', 'web/chat-ui.js', 'harmony/entry/src/main/ets/network/ChatVoice.ets']),
    feature('voice-play', '语音播放与重试', '聊天与历史中播放语音，失败可重新读取；切后台、离页时停止播放或录制。', '聊天 / 记录 → 语音播放条', ['web/chat-ui.js', 'harmony/entry/src/main/ets/pages/HistoryEntry.ets']),
    feature('location', '一次性位置分享', '点击后获取一次当前位置，先展示坐标卡片再确认发送，不覆盖实时文字草稿。', '聊天底部 ＋ → 位置 → 确认发送', ['web/chat-location.js', 'web/chat-ui.js', 'harmony/entry/src/main/ets/network/ChatLocation.ets'], { note: '网页定位依赖安全连接与浏览器权限；不是持续位置追踪。' }),
    feature('media-access', '媒体鉴权与图片处理', '图片校验后重编码并移除附加元数据；附件读取检查成员与可见记录边界。', '上传 / 读取附件时自动执行', ['server/images.mjs', 'server/chat-features.mjs', 'web/private-media-cache.js'], { note: '支持 PNG、JPEG、WebP，单张上传上限 8 MiB；未绑定消息的聊天附件满 24 小时清理。' })
  ] },
  { id: 'friends', number: '05', title: '好友与联系人', subtitle: '从认识，到开始对话', icon: 'users', color: 'blue', demo: 'friends', features: [
    feature('find-friend', '搜索用户与添加好友', '通过昵称或 Typair ID 找人，再发送好友申请。', '消息 / 联系人右上角 ＋ → 添加好友', ['web/app.js', 'server/app.mjs']),
    feature('friend-requests', '收到与发出的好友申请', '查看申请、接受或拒绝，底部联系人图标显示收到的待处理申请数。', '联系人 → 搜索框下方的好友申请', ['web/app.js', 'harmony/entry/src/main/ets/pages/Index.ets']),
    feature('copy-id', '复制自己的 Typair ID', '在添加好友入口和本人资料中查看真实 ID，方便朋友查找。', '添加好友 → 复制我的 ID', ['web/app.js', 'harmony/entry/src/main/ets/pages/AccountSecurity.ets']),
    feature('contact-groups', '字母分组与快速索引', '联系人按 A–Z / # 分组，好友较多且未搜索时显示侧边索引。', '底部导航 → 联系人', ['web/app.js', 'harmony/entry/src/main/ets/pages/HomeLists.ets'], { note: '超过 12 位好友、存在多个分组且未搜索时显示索引。' }),
    feature('contact-search', '联系人搜索', '在联系人列表直接搜索好友。网页端按显示名筛选，输入时为键盘保留空间。', '联系人 → 搜索框', ['web/app.js', 'harmony/entry/src/main/ets/model/ListData.ets']),
    feature('contact-profile', '查看好友主页与快捷聊天', '点好友头像查看有权访问的主页，也可用联系人右侧入口直接开始一对一聊天。', '联系人 → 好友头像 / 聊天按钮', ['web/profiles.js', 'server/app.mjs']),
    feature('presence-badges', '在线与勿扰头像标记', '有权限时显示在线或勿扰圆点；隐身、离线或无权查看时不展示标记。', '消息 / 联系人列表 → 头像', ['web/account-presence.js', 'server/profiles.mjs', 'harmony/entry/src/main/ets/pages/HomeLists.ets'])
  ] },
  { id: 'rooms', number: '06', title: '临时双人房间', subtitle: '只属于本次交流', icon: 'door', color: 'green', demo: 'rooms', features: [
    feature('create-room', '以本次称呼创建房间', '不必先加好友，阅读临时保留说明后创建房间，可填写本次称呼。', '消息右上角 ＋ → 创建双人房间', ['web/app.js', 'server/private-rooms.mjs']),
    feature('join-room', '六位邀请码加入', '输入六位数字邀请码申请加入，邀请码最长 10 分钟，第二人确认加入即失效。', '消息右上角 ＋ → 搜索房间', ['web/app.js', 'server/private-rooms.mjs'], { note: '“搜索房间”是按邀请码加入，没有公开房间发现列表。' }),
    feature('room-admission', '房主确认与等待界面', '来访者等房主确认后才能读写；可拒绝或取消申请，最多两位已确认参与者。', '房间等待页 → 确认 / 拒绝 / 取消', ['server/private-rooms.mjs', 'web/chat-ui.js', 'harmony/entry/src/main/ets/pages/ChatPanel.ets']),
    feature('room-alias', '临时身份与通用列表入口', '房内使用本次称呼，不展示真实账号资料和主页入口；列表不显示正文摘要或未读红点。', '临时房间 → 标题与消息列表', ['server/private-rooms.mjs', 'web/app.js']),
    feature('room-chat', '同页聊天与房内回看', '房间内支持实时书写、自己先写、文字画笔、贴纸、附件、星光及本次记录搜索。', '已确认房间 → 纸页 / 本次内容', ['web/chat-ui.js', 'server/app.mjs', 'server/private-rooms.mjs'], { note: '不进入全局搜索和聊天足迹；没有应用内复制、导出、保存附件和收藏入口。' }),
    feature('room-memory', '独立内存保存', '新房间的成员、消息和附件放在独立内存数据库，不进入长期好友消息库或常规备份。', '新建房间后自动生效', ['server/private-rooms.mjs', 'docs/PRIVATE-ROOMS.md'], { note: '只适用于新临时房间；旧版已落盘内容与旧备份不自动物理删除。' }),
    feature('room-background', '后台遮蔽与限时恢复', '切后台或锁屏立即遮蔽并停止同步；前台在场有效期 60 秒，回来先重新核验。', '房间 → 切后台 / 返回', ['web/app.js', 'harmony/entry/src/main/ets/model/ChatStore.ets', 'docs/PRIVATE-ROOMS.md']),
    feature('end-room', '任一方退出即结束', '返回或退出先确认；结束后清除双方房间入口、正文、附件、草稿与重试队列。', '房间 → 退出 / 返回 → 确认', ['server/private-rooms.mjs', 'web/app.js']),
    feature('room-expiry', '到期与断网清理', '房间最长 24 小时；任一参与者在场过期或服务重启即结束，断网退出明确区分本机清理与远端确认。', '房间超时 / 断线 / 结束', ['server/private-rooms.mjs', 'docs/PRIVATE-ROOMS.md'], { note: '不承诺阻止对方自行记录；当前没有端到端加密。' })
  ] },
  { id: 'profile', number: '07', title: '个人主页', subtitle: '让朋友多了解一点你', icon: 'user', color: 'pink', demo: 'profile', features: [
    feature('profile-home', '本人和好友主页', '头像、背景、名字、ID、签名与资料标签组成个人主页，好友仅看到授权内容。', '右上角本人头像 / 联系人头像', ['web/profiles.js', 'harmony/entry/src/main/ets/pages/ProfilePanel.ets']),
    feature('profile-fields', '资料编辑与预览', '编辑名字、签名、性别、生日、学校、地区、职业、爱好及聊天偏好。网页端按组保存，原生端逐项保存，均可预览。', '本人主页 → 编辑主页', ['web/profile-editor.js', 'harmony/entry/src/main/ets/pages/ProfilePanel.ets']),
    feature('avatar-crop', '头像选择与圆形裁剪', '主动选择图片，拖动、缩放并调整裁剪范围，确认后上传保存。', '编辑头像 / 点击自己的头像大图 → 更换', ['web/image-crop.js', 'harmony/entry/src/main/ets/pages/ProfileImageCrop.ets']),
    feature('cover-crop', '背景大图与 4:3 裁剪', '背景铺在头像、名称、签名后，点击查看大图；本人可更换，裁剪支持拖动和缩放。', '点击本人主页背景 → 更换背景', ['web/profiles.js', 'web/image-crop.js', 'harmony/entry/src/main/ets/model/CropGeometry.ets']),
    feature('cover-colors', '八种纯色背景', '雾紫、烟粉、鼠尾草、雾蓝、燕麦、可可、暮海、石墨；先预览再确认。', '背景大图 / 资料编辑 → 纯色', ['web/profile-backgrounds.js', 'harmony/entry/src/main/ets/model/ProfileBackgrounds.ets']),
    feature('profile-visibility', '资料分项可见范围', '可选登录用户、好友或仅自己，并为性别、年龄、学校、地区、职业、爱好设置展示开关。', '网页：编辑主页 → 展示设置 / 原生：编辑单项资料', ['web/profile-editor.js', 'server/profiles.mjs']),
    feature('birthday-privacy', '生日校验与年龄展示', '保存真实日历日期，按北京时间计算年龄；完整生日只对本人返回，首次填写默认不展示年龄。', '网页：基本资料 → 生日 / 原生：编辑主页 → 生日', ['server/profiles.mjs', 'web/profile-editor.js']),
    feature('interests', '爱好标签与聊天偏好', '用爱好标签和“和我聊天时”说明自己的交流习惯，并按可见范围展示。', '网页：爱好与聊天偏好 / 原生：编辑主页 → 爱好或聊天偏好', ['web/profiles.js', 'web/profile-editor.js']),
    feature('profile-image-permission', '授权图片与访客边界', '访客可看授权头像和背景，不能看到更换控件；图片读取与资料字段同样受权限约束。', '打开好友主页 / 资料图片', ['server/profiles.mjs', 'web/media-viewer.js'])
  ] },
  { id: 'calendar', number: '08', title: '聊天足迹', subtitle: '把聊过的日子点亮', icon: 'calendar', color: 'purple', demo: 'profile', features: [
    feature('calendar-heatmap', '紫色聊天日历', '用五档色阶展示每天正式发送的消息量，不把草稿或星光计入。', '本人 / 好友主页下方 → 聊天足迹', ['web/chat-calendar.js', 'harmony/entry/src/main/ets/pages/ChatCalendar.ets']),
    feature('calendar-range', '近三个月 / 全年', '切换近三个月与全年日历，查看总消息量和活跃天数。', '聊天足迹 → 范围切换', ['web/chat-calendar.js', 'server/chat-calendar.mjs']),
    feature('calendar-day', '日期详情', '点按日期查看该天消息量，日期以北京时间归日。', '聊天足迹 → 点击日期', ['web/chat-calendar.js', 'harmony/entry/src/main/ets/model/CalendarData.ets']),
    feature('calendar-scope', '本人量与共同聊天范围', '本人看到自己发送量；好友主页只展示当前访客可见的双方共同聊天，其他访客不显示活动量。', '不同访问者打开主页时自动计算', ['server/chat-calendar.mjs']),
    feature('calendar-boundary', '可见历史边界同步', '文字、图片、语音、贴纸等正式记录按条计数；已删除可见记录及临时房间不进入足迹统计。', '消息发送 / 删除记录后刷新主页', ['server/chat-calendar.mjs', 'server/conversation-state.mjs'])
  ] },
  { id: 'account', number: '09', title: '账号与安全', subtitle: '认得你，也保护你的账号', icon: 'shield', color: 'blue', demo: 'settings', features: [
    feature('identity-verification', '正式服务手机号核验', '正式服务先验证本人手机号，未开通通道或未核验时暂不能通信，仍可管理、申诉或注销。', '登录后核验页 / 设置 → 安全中心 → 身份核验', ['server/identity-verification.mjs', 'server/aliyun-sms.mjs', 'harmony/entry/src/main/ets/model/IdentityStore.ets'], { status: 'conditional', note: '依赖实际开通短信签名及模板；验证码不验证真实年龄或监护人身份。' }),
    feature('report-user', '举报与主动授权证据', '举报用户并填写说明；可主动授权一条本人有权查看的正式消息文字片段，房间只接受主动描述。', '好友主页 / 历史消息长按 / 房间与隐私 → 举报', ['server/safety.mjs', 'web/safety-ui.js', 'harmony/entry/src/main/ets/pages/SafetyPanel.ets']),
    feature('block-user', '双向通信拉黑', '拉黑后服务端阻断双方新消息、草稿、申请、互动、房间和待发推送，保留可见正式历史。', '用户主页 / 安全中心 → 拉黑名单', ['server/safety.mjs', 'server/app.mjs', 'server/offline-push.mjs']),
    feature('report-feedback', '举报进度与处理反馈', '查看本人举报的受理、核查与处理状态，以及运营者给出的结果。', '设置 → 安全中心 → 我的举报与反馈', ['server/safety.mjs', 'web/safety-ui.js']),
    feature('safety-appeals', '账号限制与申诉', '受限账号可登录查看原因、提出申诉、查看反馈、管理或注销账号，不能继续通信。', '设置 → 安全中心 → 申诉与处理反馈', ['server/safety.mjs', 'harmony/entry/src/main/ets/model/SafetyStore.ets']),
    feature('filing-display', '备案原文与官方查询', '关于页展示完整APP备案号京ICP备12345678号-1A并可打开工信部查询。', '设置 → 关于 Typair', ['web/release-config.json', 'harmony/entry/src/main/ets/model/ReleaseConfig.ets']),
    feature('safety-operations', '受控运营处理与审计', '明确指定数据目录及操作者，通过本地工具查看、处理工单、限制或恢复账号；保留必要审计并到期清理。', '运营工具 → scripts/safety-admin.mjs', ['scripts/safety-admin.mjs', 'docs/SAFETY-OPERATIONS.md'], { platform: 'server' }),
    feature('auth', '账号注册与密码登录', '使用 Typair ID、昵称、密码注册，登录保留校验、密码显隐和失败重试。', '启动页 → 登录 / 注册', ['web/app.js', 'server/app.mjs', 'harmony/entry/src/main/ets/pages/TypairAuth.ets']),
    feature('startup', '同页纸笺启动体验', '引号与品牌字标过渡到真实页面，登录等待反馈由真实请求驱动，遵循减少动态效果。', '冷启动 / 完整加载', ['web/splash.js', 'harmony/entry/src/main/ets/pages/TypairSplash.ets']),
    feature('secure-restore', '系统安全凭据与登录恢复', '原生使用 Asset Store 保存凭据，冷启动先核验账号；断网保留凭据并重连，过期则退出。', '鸿蒙客户端 → 冷启动 / 重连', ['harmony/entry/src/main/ets/network/AssetSessionVault.ets', 'docs/CONTINUITY.md'], { platform: 'native' }),
    feature('huawei-bind', '华为账号绑定与解绑', '现有账号验证当前密码后绑定华为身份；解绑还须验证匹配身份，保留原好友与消息。', '设置 → 账号与安全 → 华为账号', ['harmony/entry/src/main/ets/model/HuaweiAccountStore.ets', 'server/huawei-accounts.mjs'], { platform: 'native', status: 'conditional', note: '依赖华为 Account Kit 与应用 Client ID 配置；解绑会撤销旧登录。' }),
    feature('huawei-login', '华为账号登录', '已绑定华为身份可登录原 Typair 账号，不自动合并或创建账号。', '原生登录页 → 华为账号登录', ['harmony/entry/src/main/ets/pages/TypairAuth.ets', 'server/huawei-identity.mjs', 'docs/HUAWEI-ACCOUNT.md'], { platform: 'native', status: 'conditional', note: '项目记录显示已在 0.2.26 真机绑定与登录；当前系统授权仍以设备状态为准。' }),
    feature('password-recovery', '华为身份找回密码', '输入原 Typair ID 和新密码，经匹配华为身份验证后重设，撤销全部旧登录。', '原生登录页 → 忘记密码', ['harmony/entry/src/main/ets/model/HuaweiAccountStore.ets', 'server/huawei-accounts.mjs'], { platform: 'native', status: 'conditional', note: '要求此前已绑定华为身份；真实账号重设未在本次梳理中执行。' }),
    feature('change-password', '验证旧密码后改密', '输入当前密码、新密码与确认密码，成功后撤销全部旧登录并返回登录页。', '设置 → 账号与安全 → 修改密码', ['harmony/entry/src/main/ets/pages/AccountSecurity.ets', 'server/account-security.mjs'], { platform: 'native' }),
    feature('login-records', '真实登录记录', '展示本人最近 20 条真实登录，服务端最多保留 50 条，包含时间与客户端类型。', '设置 → 账号与安全 → 登录记录', ['harmony/entry/src/main/ets/pages/AccountSecurity.ets', 'server/account-security.mjs'], { platform: 'native', note: '不记录 IP 或精确位置，不补造升级之前的登录历史。' }),
    feature('current-device', '当前设备信息', '显示 HarmonyOS 手机、本机、正在使用，查看与复制真实 Typair ID。', '设置 → 账号与安全', ['harmony/entry/src/main/ets/pages/AccountSecurity.ets'], { platform: 'native', note: '没有全部设备列表或退出其他设备的管理入口。' }),
    feature('close-account', '验证后注销账号', '阅读说明后输入密码与完整 ID，再次确认；清理资料、好友、绑定和凭据，结束临时房间。', '设置 → 账号与安全 → 注销账号', ['harmony/entry/src/main/ets/pages/AccountSecurity.ets', 'server/account-security.mjs'], { platform: 'native', note: '对方已有正式消息以匿名作者保留，旧备份不即时擦除。' }),
    feature('logout', '退出当前设备', '立即清理本机身份、私有内容与通知，再撤销当前服务端会话；换号隔离迟到结果。', '设置 → 退出登录', ['web/app.js', 'harmony/entry/src/main/ets/model/ChatStore.ets'], { note: '断网退出可确认本机清理，远端撤销须收到服务端确认。' }),
    feature('credential-protection', '密码与身份验证保护', '密码以随机盐 scrypt 保存，会话令牌保存摘要；华为身份验证签名、应用标识及一次性挑战。', '注册 / 登录 / 安全操作时自动执行', ['server/app.mjs', 'server/huawei-identity.mjs', 'server/huawei-accounts.mjs'])
  ] },
  { id: 'settings', number: '10', title: '状态、设置与隐私', subtitle: '按自己的节奏使用', icon: 'settings', color: 'green', demo: 'settings', features: [
    feature('presence-mode', '在线 / 隐身 / 勿扰', '账号状态跨端保存；隐身仍可聊天，好友无法从返回字段区分隐身与离线。', '本人主页 → 设置 → 我的状态', ['web/account-presence.js', 'server/profiles.mjs', 'harmony/entry/src/main/ets/pages/PresenceSettings.ets']),
    feature('presence-visibility', '在线状态谁可见', '设置登录用户、好友或仅自己可见，与真实同页在场分别判断。', '资料可见范围 / 设置 → 隐私与记录', ['server/profiles.mjs', 'harmony/entry/src/main/ets/pages/SettingsPanel.ets']),
    feature('foreground-notifications', '好友消息系统提醒', '主动开启并授权后，仅提醒正式好友消息；正在阅读对应会话、草稿和房间消息不触发。', '原生设置 → 好友消息提醒', ['harmony/entry/src/main/ets/network/FriendNotifications.ets', 'docs/CONTINUITY.md'], { platform: 'native', note: '通知只显示通用提示，不展示正文或昵称；隐身与勿扰会暂停并关闭提醒偏好。' }),
    feature('offline-push', '华为离线消息推送', '应用后台或关闭时通过 Push Kit 接收通用好友提醒，点击后重新核验账号与会话。', '原生设置 → 开启好友消息提醒', ['server/offline-push.mjs', 'harmony/entry/src/main/ets/network/HuaweiPushDevice.ets', 'docs/OFFLINE-PUSH.md'], { platform: 'native', status: 'conditional', note: '代码已接入，项目记录有调试签名真机送达与冷启动验证；正式服务、推送签名、系统权限与云端配置仍是使用条件。' }),
    feature('policies', '五份政策与使用帮助', '隐私政策、用户协议、未成年人保护规则、第三方服务清单、联系与使用帮助均可阅读。', '登录页政策入口 / 设置 → 隐私与记录', ['web/legal/policies.json', 'web/legal-ui.js', 'harmony/entry/src/main/ets/pages/LegalPages.ets']),
    feature('first-consent', '首次使用与政策版本确认', '年龄范围与两项同意默认不选；同意前不恢复账号或连接账号服务，记录本机与账号政策版本。', '首次使用 / 政策版本变化', ['web/legal-ui.js', 'server/legal.mjs', 'harmony/entry/src/main/ets/model/LegalStore.ets']),
    feature('withdraw-consent', '撤回同意', '在线撤回删除同意记录、撤销全部登录并结束房间；离线先清理本机并说明远端处理边界。', '设置 → 隐私与记录 → 撤回同意', ['server/legal.mjs', 'web/legal-ui.js', 'harmony/entry/src/main/ets/pages/SettingsPanel.ets']),
    feature('minor-gate', '未成年人年龄声明与阻断', '未成年声明可以阅读规则，但当前不开放注册或聊天，服务端同步拒绝对应声明。', '首次使用 → 选择年龄范围', ['web/legal-ui.js', 'server/legal.mjs', 'docs/PRIVACY-AND-STORE.md'], { note: '年龄声明不等于实名认证；未成年人核验与监护人同意流程尚未接入。' }),
    feature('connection-settings', '连接状态、地址与检测重连', '原生设置展示真实连接状态，可复制服务地址并检测重连；开发环境可换地址后重新登录。', '原生设置 → 连接设置', ['harmony/entry/src/main/ets/pages/SettingsPanel.ets', 'harmony/entry/src/main/ets/model/SettingsStore.ets'], { platform: 'native' }),
    feature('about-version', '关于与真实安装版本', '原生关于页显示应用图标、实际安装版本和 HarmonyOS 原生版说明。', '原生设置 → 关于 Typair', ['harmony/entry/src/main/ets/pages/SettingsPanel.ets'], { platform: 'native' }),
    feature('reduced-motion', '减少动态效果与系统字体', '系统减少动态优先，星光可降为静态反馈；原生界面遵循系统字体，装饰不阻挡输入。', '系统辅助功能 / 应用动效与触感设置', ['web/motion.js', 'web/paper-stars.js', 'harmony/entry/src/main/ets/model/PaperTheme.ets']),
    feature('backup', '一致性备份与保留期限', '服务管理工具提供包含 WAL 的一致备份，新受管快照设置 30 天保留，保留旧备份供单独核查。', '维护工具 → scripts/backup-data.mjs', ['scripts/backup-data.mjs', 'server/backup-retention.mjs'], { platform: 'server', note: '这是服务维护能力，没有面向用户的聊天导出或备份按钮；临时房间不在常规备份中。' }),
    feature('deployment', '正式 HTTPS 与部署支持', '提供 Docker、Caddy、生产端点检查及 SSE 配置，公网配置默认只开放接口与指定政策页面。', '部署目录 / 正式客户端构建流程', ['server/deployment.mjs', 'deploy/Caddyfile', 'docs/PUBLIC-DEPLOYMENT.md'], { platform: 'server', status: 'conditional', note: '本次仅核对本地实现；未验证当前云端版本、政策链接、备案、发布签名或商店审核状态。' })
  ] }
];

export const BOUNDARIES = [
  { title: '动态与社交内容', status: 'removed', label: '当前已移除', summary: '动态发布、评论、投票、接龙、共同回忆、生活碎片、开场问题及对应通知不在当前版本功能入口中。旧行封存，不代表仍可使用。', sources: ['README.md', 'web/profile-home.js', 'server/profiles.mjs'] },
  { title: '回复与消息回应', status: 'removed', label: '当前入口已移除', summary: '0.2.27 起聊天与历史菜单不提供回复、回应。原消息及后台兼容数据保留；贴纸接住、回送仍可使用。', sources: ['docs/PAPER-STARS.md', 'web/chat-ui.js'] },
  { title: '共享表情盒与暗号', status: 'reserved', label: '仅底层兼容保留', summary: '服务端仍存在共享盒、双方同意暗号及旧实时回应接口，但当前网页与原生页面没有相应可操作入口，不列为现版可用功能。', sources: ['server/chat-features.mjs', 'web/chat-ui.js', 'harmony/entry/src/main/ets/pages/ChatPanel.ets'] },
  { title: '旧三种聊天布局', status: 'reserved', label: '仅偏好兼容保留', summary: '偏好接口兼容 duo / context / paper，当前实际聊天使用同页纸笺布局，没有三布局切换入口。', sources: ['server/chat-features.mjs', 'web/chat-ui.js'] },
  { title: '未成年人正式接入', status: 'pending', label: '尚未开放', summary: '已有年龄声明、规则和注册阻断；实名认证、监护人核验及相关开通流程尚未完成。', sources: ['server/legal.mjs', 'docs/PRIVACY-AND-STORE.md'] },
  { title: '端到端加密', status: 'pending', label: '尚未实现', summary: '当前没有端到端加密。临时保存、退出清理与 HTTPS 均不能等同于服务器无法读取聊天内容。', sources: ['docs/PRIVATE-ROOMS.md', 'docs/PUBLIC-DEPLOYMENT.md'] },
  { title: '生产部署与商店状态', status: 'conditional', label: '本次未核验线上', summary: '本地具备 HTTPS 部署、正式构建与政策材料；本页不把历史云端记录、自动测试或构建成功当作当前线上和商店验收通过。', sources: ['harmony/BUILD_STATUS.json', 'docs/PRIVACY-AND-STORE.md'] }
];

export const FEATURES = MODULES.flatMap(module => module.features.map(item => ({ ...item, moduleId: module.id, moduleTitle: module.title, color: module.color })));
