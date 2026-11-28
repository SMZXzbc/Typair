import { readFile, writeFile, copyFile, mkdir } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import sharp from 'sharp';

// A new dated handoff. Never rewrite historical 0.2.29 test or release evidence.
const root = resolve('artifacts/store-readiness/20261029'), output = join(root, 'materials');
const pkg = JSON.parse(await readFile('package.json', 'utf8'));
const policy = JSON.parse(await readFile('web/legal/policies.json', 'utf8'));
const filing = JSON.parse(await readFile('web/release-config.json', 'utf8'));
await mkdir(join(output, 'policies'), { recursive: true });
await mkdir(join(output, 'icons'), { recursive: true });
for (const doc of policy.documents) await copyFile(`web/legal/${doc.id}.html`, join(output, 'policies', `${doc.id}.html`));
await copyFile('web/icon.svg', join(output, 'icons', 'Typair-original.svg'));
for (const size of [512, 1024]) await sharp('web/icon.svg').resize(size, size).png().toFile(join(output, 'icons', `Typair-${size}.png`));
const text = (name, value) => writeFile(join(output, name), value.trim() + '\n');
await text('商店文案.txt', `应用名称：Typair
平台：HarmonyOS原生手机应用
版本：${pkg.version}
运营者：${policy.operator}（${policy.operatorType}）
支持/隐私/投诉邮箱：${policy.email}
现有备案原文：${filing.appFilingNumber}
APP完整备案号：${filing.appFilingKind === 'app' ? filing.appFilingNumber + '（用户提供；提交前核对官方记录）' : '须核实官方结果中的末尾标识，不能以网站ICP备案号代替'}

一句话简介：同页书写，从容交流。

详细介绍：
Typair是一款以“同页纸笺”为灵感的一对一交流工具。双方进入同一实时页且开启共享时，可以看见彼此正在书写的文字；也可以选择“自己先写”，准备好后再发送。共享输入开启时，未点击发送的文字也可能被对方看见。
添加好友后可发送文字、图片、语音或一次性位置，并在聊天记录中继续阅读。邀请码双人房间需房主确认，本版新房间内容仅在运行内存临时保存，结束、到期或重启后清理。
双方同页时可长按空白送出星光，管理字迹、通知、在线状态和资料可见范围。安全中心支持举报、拉黑、处理反馈及申诉。

本版更新：新增应用内举报、双向拉黑、安全中心、运营处理与申诉反馈；新增手机号核验接入和正式服务通信门禁；更新隐私政策、备案展示和发布检查。

开通边界：正式通信要求完成适用手机号核验；必须先实际开通短信通道，未配置时不能使用通信。当前未成年人身份及监护人核验仍未开通，不向未成年声明用户开放。手机号验证码不验证真实年龄。
分类：按实际一对一即时通讯/社交功能选择华为控制台对应类别；主体及版权、安全评估等材料按控制台实际要求确认。
年龄分级：按控制台问卷和真实功能填写，不凭应用内年龄声明推断分级，也不宣称全年龄已开放。

政策链接（公网验收成功后填写）：
${policy.documents.map(doc => `${doc.title}：https://api.typair.example/legal/${doc.id}.html`).join('\n')}

不可宣称：端到端加密、绝对安全、保证不能截图、消息通知必达、注销立即擦除双方记录和备份、已完成身份证/年龄/监护人核验。
`);
await text('审核操作说明.txt', `Typair ${pkg.version} 审核操作说明

提交前须完成：实际类别及主体资质确认、完整APP备案核实、部署本版后端与五份政策、实际开通适用手机号核验、最终版本真机验收、最终原生截图。

审核账号A、B：待目标正式环境按适用机制创建并核验，不使用内存自动测试账号，不伪造实名或设置隐藏免验入口。账号密码只填商店专用审核字段；不得公开写进截图、文案、源码或普通报告。

1. 首次使用：不选年龄且两项同意默认未勾选；拒绝时仍可阅读五份政策。未成年声明暂不开通注册和聊天。成年人主动同意后登录；正式环境先验证本人手机号，未开通短信时显示不可开通说明。
2. 两端登录A、B，添加好友并接受，进入同一实时页。验证未发送中文共享、“自己先写”、正式发送、图片预览、历史、星光和断网重连。
3. 在用户主页或聊天菜单举报，填写原因和说明；如选择一条正式消息作证据须主动授权。临时房间只提交本人描述，不复制房间正文或草稿。我的举报中可查看处理状态。
4. 拉黑后双方新的消息、好友申请、共享草稿、互动、房间与推送受服务端限制；原有本人可见正式历史保留。解除后重新进入聊天验证恢复。
5. 使用一次性专用账号验证改密、注销、在线撤回及离线撤回边界。不要注销审核账号A/B或真实用户。
6. 运营者通过受控本地工具处理举报，填写反馈；受限用户仍可登录安全中心提交申诉、查看反馈、注销或退出。
7. 在真机完成相机/麦克风/位置/通知权限拒绝、锁屏、后台、进程关闭、通知点击冷启动、系统键盘、大字体、切网及双端体验。自动测试和浏览器图片不替代原生截图或硬件验收。

政策版本：${policy.version}。公网发布包、审核账号、真实短信与真机状态以本次最终验收报告为准。
`);
await writeFile(join(output, '隐私标签填写依据.json'), JSON.stringify({ version: pkg.version, policyVersion: policy.version, note: '按华为当前表单逐项映射；这不是控制台已保存或官方通过的证明。', items: [
  { data: '账号ID、昵称、密码摘要及登录凭据', purpose: '账号登录和安全', optional: false },
  { data: '手机号（发送时）、带密钥摘要、掩码和核验时间', purpose: '适用手机号核验与防滥用', condition: '实际开通短信服务且用户主动操作；不验证真实年龄' },
  { data: '好友、正式消息及附件、字迹标记', purpose: '双方通信与可见历史', retention: '按隐私政策，不固定天数自动删除' },
  { data: '未发送草稿及新临时房间内容', purpose: '主动开启的实时交流', retention: '仅运行内存，按状态和到期规则清理' },
  { data: '可选资料、头像、封面', purpose: '用户主动设置的主页及身份展示', optional: true },
  { data: '图片、语音和一次性位置', purpose: '主动预览并确认发送的附件', optional: true },
  { data: '华为绑定摘要、授权凭据', purpose: '主动绑定、登录和找回', optional: true },
  { data: 'Push Token、匿名绑定、固定通知标识', purpose: '主动开启的好友消息提醒', optional: true },
  { data: '举报、主动授权的一条有限文字证据、反馈、申诉及审计', purpose: '受理投诉和安全处置', retention: '创建日起最多180天，备份按独立规则' },
  { data: '拉黑关系及当前账号限制状态', purpose: '阻断骚扰与执行处理', retention: '解除、恢复或注销前按必要范围保存' }
] }, null, 2) + '\n');
await writeFile(join(output, '最终验收待办.json'), JSON.stringify({ version: pkg.version, pending: ['完整APP备案号和官方结果核实', '华为类别、个人主体适用性及资质要求核实', '正式服务器部署与公网验收', '短信通道开通、实名适用性确认和真实联调', '最终版本真机矩阵', '最终原生截图', '两个正式可用审核账号', '商店隐私检测及提交'], screenshotSource: '仅接收最终原生实际截图；不复制历史浏览器参考图冒充。' }, null, 2) + '\n');
await text('交付说明.txt', `本目录为Typair ${pkg.version}上架准备材料。政策版本${policy.version}。材料不含登录密码、短信密钥、签名私钥或真实聊天。实际待办见最终验收待办.json，验证结果见上级目录日志和报告。`);
console.log(JSON.stringify({ materials: output, version: pkg.version, nativeScreenshots: false, reviewAccountsCreated: false }));
