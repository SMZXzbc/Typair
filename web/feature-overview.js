import { REVIEW, MODULES, FEATURES, BOUNDARIES } from './feature-catalog.js';
import { STICKERS } from './chat-catalog.js';

const $ = selector => document.querySelector(selector);
const escapeHTML = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const paths = {
  pen: '<path d="m15 3 6 6M4 14 15 3a2 2 0 0 1 3 0l3 3a2 2 0 0 1 0 3L10 20l-7 1Z"/><path d="m4 14 6 6"/>',
  message: '<path d="M21 11.5a8.5 8.5 0 0 1-8.5 8.5H4l-2 2V11.5A8.5 8.5 0 0 1 10.5 3h2a8.5 8.5 0 0 1 8.5 8.5Z"/><path d="M7 9h9M7 13h6"/>',
  spark: '<path d="m12 3 2.6 6.4L21 12l-6.4 2.6L12 21l-2.6-6.4L3 12l6.4-2.6Z"/><path d="M21 2v4M19 4h4"/>',
  image: '<rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8" cy="8" r="1.5"/><path d="m3 17 5-5 4 4 4-6 5 7"/>',
  users: '<circle cx="9" cy="8" r="3"/><path d="M3 21v-3a6 6 0 0 1 12 0v3M17 5a3 3 0 0 1 0 6M18 15a5 5 0 0 1 3 5"/>',
  door: '<path d="M4 21h16M6 21V4h12v17M10 4v17M14 12h.1"/><path d="M18 4 10 2v19"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21v-2a8 8 0 0 1 16 0v2"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4M17 3v4M3 10h18M7 14h2M12 14h2M7 17h2M12 17h2"/>',
  shield: '<path d="m12 3 9 4v5c0 5-9 10-9 10S3 17 3 12V7Z"/><path d="m8 12 3 3 5-6"/>',
  settings: '<path d="m10 3-.7 3-2.6 1L4 6 2 10l2 2-.2 3L2 17l2 4 3-1 3 1 1 2h4l1-3 3-1 2 1 2-4-2-2v-3l2-2-2-4-3 1-2-1-1-3Z" transform="translate(0 -1) scale(.95)"/><circle cx="12" cy="12" r="3"/>',
  grid: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.1M3 12h.1M3 18h.1"/>',
  search: '<circle cx="10" cy="10" r="7"/><path d="m15 15 6 6"/>',
  'arrow-down': '<path d="M12 3v18m-6-6 6 6 6-6"/>',
  'arrow-right': '<path d="M3 12h18m-6-6 6 6-6 6"/>',
  'check-circle': '<circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  layers: '<path d="m12 3 10 6-10 6L2 9Zm-9 10 9 6 9-6M3 17l9 6 9-6"/>',
  file: '<path d="M14 2H5v20h14V7Zm0 0v6h5M8 12h8M8 16h6"/>',
  smile: '<circle cx="12" cy="12" r="9"/><path d="M8 14a4 4 0 0 0 8 0M8 9h.1M16 9h.1"/>',
  plus: '<path d="M12 4v16M4 12h16"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v6l4 2"/>',
  camera: '<path d="M3 7h4l2-3h6l2 3h4v14H3Z"/><circle cx="12" cy="13" r="4"/>',
  voice: '<rect x="9" y="2" width="6" height="13" rx="3"/><path d="M5 10v2a7 7 0 0 0 14 0v-2M12 19v4M8 23h8"/>',
  location: '<path d="M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="3"/>',
  lock: '<rect x="4" y="10" width="16" height="12" rx="2"/><path d="M7 10V7a5 5 0 0 1 10 0v3M12 15v3"/>'
};
const icon = name => `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">${paths[name] || paths.spark}</svg>`;
const platformLabel = platform => ({both:'Web + HarmonyOS',native:'HarmonyOS',server:'服务维护'}[platform]);
const state = { module: 'all', query: '', platform: 'all', view: 'cards' };
const demo = { mode:'writing', text:'那我们，把这一刻留下来。', private:false, highlight:false, pack:'jelly', sticker:'jelly-hug', room:'waiting', color:'#dbd2e5', presence:'online', notifications:false, sent:[] };
let toastTimer;
let starTimer;
let returnFocus;

function hydrateIcons(root = document) {
  root.querySelectorAll('[data-icon]').forEach(node => { node.innerHTML = icon(node.dataset.icon); });
}

function init() {
  $('#module-count').textContent = String(MODULES.length);
  $('#feature-count').textContent = String(FEATURES.length);
  const navLabels = { media:'图片·语音·位置', settings:'状态与隐私' };
  $('#module-nav').innerHTML = `<button type="button" class="nav-item active" data-module="all" aria-pressed="true">${icon('grid')}<span>全部功能</span><span class="nav-number">${FEATURES.length}</span></button><div class="nav-divider"></div>` + MODULES.map(module => `<button type="button" class="nav-item" data-module="${module.id}" aria-pressed="false">${icon(module.icon)}<span>${escapeHTML(navLabels[module.id] || module.title)}</span><span class="nav-number">${module.number}</span></button>`).join('');
  $('#module-map').innerHTML = MODULES.map(module => `<button type="button" class="module-tile color-${module.color}" data-module="${module.id}" aria-pressed="false"><span class="tile-number">${module.number}</span><span class="module-icon">${icon(module.icon)}</span><strong>${escapeHTML(module.title)}</strong><small>${escapeHTML(module.subtitle)}</small><span class="tile-bottom"><span>${module.features.length} 项功能</span><span>↗</span></span></button>`).join('');
  $('#boundary-grid').innerHTML = BOUNDARIES.map(item => `<article class="boundary-card" data-status="${item.status}"><div class="boundary-card-heading"><strong>${escapeHTML(item.title)}</strong><span class="boundary-label">${escapeHTML(item.label)}</span></div><p>${escapeHTML(item.summary)}</p></article>`).join('');
  hydrateIcons();
  renderCatalog();
  renderDemo('writing');
  bindEvents();
}

function matchesPlatform(feature) {
  return state.platform === 'all' || feature.platform === state.platform || (feature.platform === 'both' && ['web', 'native'].includes(state.platform));
}

function matchesQuery(feature) {
  const text = `${feature.title} ${feature.summary} ${feature.entry} ${feature.note || ''} ${feature.moduleTitle} ${platformLabel(feature.platform)}`.toLowerCase();
  return state.query.toLowerCase().trim().split(/\s+/).filter(Boolean).every(term => text.includes(term));
}

function highlighted(value) {
  const safe = escapeHTML(value);
  const query = state.query.trim();
  if (!query || query.length > 60) return safe;
  const pattern = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return safe.replace(new RegExp(pattern, 'gi'), match => `<mark>${match}</mark>`);
}

function renderCatalog() {
  const visible = FEATURES.filter(feature => (state.module === 'all' || feature.moduleId === state.module) && matchesPlatform(feature) && matchesQuery(feature));
  $('#feature-results').classList.toggle('view-list', state.view === 'list');
  $('#feature-results').innerHTML = MODULES.map(module => {
    const items = visible.filter(feature => feature.moduleId === module.id);
    if (!items.length) return '';
    return `<section class="feature-group color-${module.color}" aria-labelledby="group-${module.id}"><h3 class="feature-group-heading" id="group-${module.id}"><span class="module-icon">${icon(module.icon)}</span>${escapeHTML(module.title)}<small>${items.length} 项</small><span class="group-line"></span></h3><div class="feature-grid">${items.map(feature => `<button type="button" class="feature-card" data-feature="${feature.id}" aria-label="查看${escapeHTML(feature.title)}的详情"><span class="feature-card-title"><i class="feature-status ${feature.status === 'conditional' ? 'conditional' : ''}" aria-hidden="true"></i><strong>${highlighted(feature.title)}</strong></span><p>${highlighted(feature.summary)}</p><span class="feature-card-bottom"><span class="platform-badge">${platformLabel(feature.platform)}${feature.status === 'conditional' ? ' · 需配置' : ''}</span><span>查看详情 ↗</span></span></button>`).join('')}</div></section>`;
  }).join('');
  $('#results-count').textContent = `${visible.length} / ${FEATURES.length} 项`;
  $('#selected-module-label').textContent = state.module === 'all' ? '全部功能' : MODULES.find(module => module.id === state.module).title;
  $('#empty-results').hidden = visible.length > 0;
  document.querySelectorAll('[data-module]').forEach(button => {
    const active = button.dataset.module === state.module;
    button.setAttribute('aria-pressed', String(active));
    button.classList.toggle(button.classList.contains('module-tile') ? 'selected' : 'active', active);
  });
  $('#view-cards').setAttribute('aria-pressed', String(state.view === 'cards'));
  $('#view-list').setAttribute('aria-pressed', String(state.view === 'list'));
}

function resetFilters() {
  Object.assign(state, { module:'all', query:'', platform:'all' });
  $('#feature-search').value = '';
  $('#platform-filter').value = 'all';
  renderCatalog();
}

function showDetail(id) {
  const feature = FEATURES.find(item => item.id === id);
  if (!feature) return;
  const module = MODULES.find(item => item.id === feature.moduleId);
  $('#detail-module').textContent = `${module.number} / ${module.title}`;
  $('#feature-detail').innerHTML = `<h2 id="detail-title">${escapeHTML(feature.title)}</h2><div class="detail-badges"><span>${platformLabel(feature.platform)}</span><span class="${feature.status === 'conditional' ? 'condition' : ''}">${feature.status === 'conditional' ? '需要配置条件' : '当前实现'}</span><span>v${REVIEW.version}</span></div><p class="detail-description">${escapeHTML(feature.summary)}</p><div class="detail-entry"><span>从哪里进入</span><p>${escapeHTML(feature.entry)}</p></div>${feature.note ? `<div class="detail-note"><strong>使用条件与边界</strong>${escapeHTML(feature.note)}</div>` : ''}<details class="detail-sources"><summary>查看实现线索 · ${feature.sources.length} 处</summary><ul>${feature.sources.map(source => `<li><code>${escapeHTML(source)}</code></li>`).join('')}</ul><p>依据当前本地源文件整理；示意不代表真机或云端验收。</p></details><button type="button" class="button button-primary detail-demo" data-detail-demo="${module.demo}">查看这个领域的示意 ${icon('arrow-right')}</button>`;
  returnFocus = document.activeElement;
  $('#feature-dialog').showModal();
  $('#close-detail').focus();
}

function closeDetail() { $('#feature-dialog').close(); }

function feedback(text) { $('#demo-feedback').textContent = text.length > 105 ? text.slice(0, 105) + '…' : text; }
function toast(text) {
  clearTimeout(toastTimer);
  $('#page-toast').textContent = text;
  $('#page-toast').hidden = false;
  toastTimer = setTimeout(() => { $('#page-toast').hidden = true; }, 2500);
}

const sampleIdentity = () => `<div class="demo-identity"><span class="demo-avatar">满</span><strong>小满<small>此刻都在 · 共享输入</small></strong></div><span class="demo-more" aria-hidden="true">···</span>`;

function writingDemo() {
  return `${sampleIdentity()}<div class="demo-peer${demo.highlight ? ' highlight' : ''}" id="demo-peer"><div class="paper-label"><span>小满</span><span>正在写</span></div><p>今天的晚霞很温柔，<br>想分你一半。<span class="demo-caret"></span></p></div><div class="paper-seam" aria-hidden="true">“</div><div class="demo-own"><div class="paper-label"><span>我</span><button type="button" class="demo-private" id="demo-private" aria-pressed="${demo.private}">${demo.private ? '恢复共享' : '自己先写'}</button></div><label class="sr-only" for="demo-writing-input">体验同页书写，输入示例文字</label><textarea id="demo-writing-input" maxlength="4000" placeholder="在这里，写下此刻想说的话…">${escapeHTML(demo.text)}</textarea><div class="demo-bottom"><div class="demo-tools"><button type="button" class="demo-tool" data-demo-action="stickers" aria-label="打开表情示意">${icon('smile')}</button><button type="button" class="demo-tool" data-demo-action="highlight" aria-label="给示例文字加荧光标记" aria-pressed="${demo.highlight}">${icon('pen')}</button><button type="button" class="demo-tool" data-demo-action="star" aria-label="送出示例星光">${icon('spark')}</button><button type="button" class="demo-tool" data-demo-action="media" aria-label="查看附件工具示意">${icon('plus')}</button></div><button type="button" class="demo-send" id="demo-send">发送 ${icon('arrow-right')}</button></div></div>`;
}

function stickersDemo() {
  const ids = ['hug','listening','happy','missyou','goodnight','innocent','thanks','ok'];
  const stickers = ids.map(id => STICKERS.find(item => item.id === `${demo.pack}-${id}`)).filter(Boolean);
  const selected = STICKERS.find(item => item.id === demo.sticker);
  return `<h3 class="demo-title">${icon('smile')} 小引号原创表情 <span class="demo-subtitle">48 个 · 两种画风</span></h3><div class="demo-sticker-tabs"><button type="button" class="${demo.pack === 'jelly' ? 'active' : ''}" data-pack="jelly" aria-pressed="${demo.pack === 'jelly'}">软糯果冻</button><button type="button" class="${demo.pack === 'doodle' ? 'active' : ''}" data-pack="doodle" aria-pressed="${demo.pack === 'doodle'}">手绘涂鸦</button></div><div class="demo-sticker-grid">${stickers.map(item => `<button type="button" class="sticker-choice ${demo.sticker === item.id ? 'selected' : ''}" data-sticker="${item.id}" aria-label="选择${item.label}表情" aria-pressed="${demo.sticker === item.id}"><img src="./assets/stickers/${item.file}" alt="" width="57" height="57"><span>${item.label}</span></button>`).join('')}</div><div class="sticker-selected">${selected ? `<img src="./assets/stickers/${selected.file}" alt="已选${selected.label}"><span>已选：${selected.label}</span><button type="button" class="demo-send" data-demo-action="send-sticker">送到纸页 ↗</button>` : ''}</div>`;
}

function roomsDemo() {
  const connected = demo.room === 'connected', ended = demo.room === 'ended';
  return `<h3 class="demo-title">临时双人房间 ${icon('lock')}</h3><div class="room-illustration"><span class="room-person">你</span>${icon('spark')}<span class="room-person ${connected ? '' : 'waiting'}">${connected ? 'TA' : '…'}</span></div><div class="room-center"><h3>${ended ? '这次交流，轻轻收好。' : connected ? '两个人，同一页。' : '留一个位置，给此刻。'}</h3><p>${ended ? '示意内容已清理，房间入口已结束。' : connected ? '已确认加入 · 邀请码已失效<br>本次内容仅在房间有效期间保留。' : '无需先加好友，凭邀请码申请加入。<br>房主确认后，开始本次交流。'}</p>${!connected && !ended ? '<div class="room-code">246 810</div><span class="room-code-caption">示例邀请码 · 不可用于真实房间</span>' : '<div class="room-code">“ ”</div>'}<br><button type="button" class="room-action" data-demo-action="room-next">${ended ? '重新创建示例房间' : connected ? '体验结束本次房间' : '模拟房主确认加入'}</button></div><div class="room-rules"><span>${icon('users')}最多 2 人</span><span>${icon('clock')}最长 24 小时</span><span>${icon('door')}退出即结束</span></div>`;
}

const profileColors = [['雾紫','#dbd2e5'],['烟粉','#e8d0d4'],['鼠尾草','#cdd8c5'],['雾蓝','#c9d7e2'],['燕麦','#e4dbc9'],['可可','#b9a08e'],['暮海','#7d909d'],['石墨','#777780']];
function profileDemo() {
  const values = Array.from({length:42}, (_, i) => (i * 7 + i % 5) % 9);
  const shades = ['#ece7ed','#ddd1e6','#c8b6d6','#af95c1','#9574ac'];
  return `<div class="profile-demo-cover" id="profile-demo-cover" style="background:${demo.color}"><span>收集一点，平凡的快乐。</span><span class="demo-avatar">满</span></div><div class="profile-demo-identity"><strong>小满</strong><p>慢慢说，我在听。</p><div class="profile-swatches" aria-label="体验八种纯色背景">${profileColors.map(([name,color]) => `<button type="button" style="--swatch:${color}" data-cover-color="${color}" aria-label="${name}背景" aria-pressed="${demo.color === color}"></button>`).join('')}<span>试试换色</span></div><div class="demo-calendar-title">聊天足迹<span>示例 · 近三个月</span></div><div class="mini-calendar" aria-label="虚构的聊天足迹示意">${values.map((value, i) => `<button type="button" class="mini-day" style="background:${shades[value % 5]}" data-calendar-day="${i + 1}" data-calendar-count="${value}" aria-label="示例第${i + 1}天，${value}条消息"></button>`).join('')}</div><div class="mini-calendar-caption"><span>点亮聊过的日子</span><span>少 ░ ▒ ▓ 多</span></div></div>`;
}

function settingsDemo() {
  return `<h3 class="demo-title">设置 ${icon('settings')}</h3><div class="settings-demo-group"><p>我的状态</p><div class="presence-options" role="group" aria-label="模拟账号状态">${[['online','在线'],['invisible','隐身'],['dnd','勿扰']].map(([id,label]) => `<button type="button" data-presence="${id}" aria-pressed="${demo.presence === id}">${label}</button>`).join('')}</div></div><div class="settings-demo-row"><span>好友消息提醒<small>仅在线时可开启</small></span><button type="button" class="demo-switch" role="switch" aria-label="模拟好友消息提醒" aria-checked="${demo.notifications}" ${demo.presence !== 'online' ? 'disabled' : ''} id="demo-notification"></button></div><p class="demo-subtitle">${demo.presence === 'online' ? '对允许查看状态的朋友显示在线。' : demo.presence === 'invisible' ? '不展示在线标记，仍可正常聊天。' : '对朋友显示勿扰，暂停消息提醒。'}</p>${['账号与安全','隐私与记录','连接设置','关于 Typair'].map(label => `<div class="settings-small-row"><span>${label}</span><span>›</span></div>`).join('')}`;
}

function historyDemo() {
  const messages = demo.sent.length ? demo.sent.slice(-3) : ['我想把今天的好心情，分你一点。','那就把这句话，留在这一页。'];
  return `<h3 class="demo-title">纸页聊天记录 ${icon('search')}</h3><label class="sr-only" for="demo-history-search">在示例记录中搜索</label><input id="demo-history-search" class="demo-history-search" placeholder="搜索示例记录…" type="search"><div class="demo-history"><div class="history-date">2026 年 10 月 25 日 · 示例</div><p><small>小满</small>今天的晚霞很温柔。</p><div id="demo-history-messages">${messages.map(text => `<p class="history-mine"><small>我</small>${escapeHTML(text)}</p>`).join('')}</div></div>`;
}

function mediaDemo() {
  return `<h3 class="demo-title">文字之外，也有心意。 ${icon('plus')}</h3><p class="demo-subtitle">四个附件工具，主动选择、预览，再确认。</p><div class="demo-media-grid">${[['image','图片'],['camera','拍摄'],['location','位置'],['voice','语音']].map(([id,label]) => `<button type="button" data-media-demo="${id}">${icon(id)}${label}</button>`).join('')}</div><div id="demo-media-preview" class="demo-media-preview"><div>${icon('image')}<span> 选择上方工具查看示意</span><small>这里不会申请权限或上传内容</small></div></div>`;
}

function friendsDemo() {
  return `<h3 class="demo-title">联系人 ${icon('users')}</h3><p class="demo-subtitle">头像进入主页，右侧入口直接聊天。</p><div class="demo-alphabet">A</div><div class="demo-contact"><span class="demo-avatar">安</span><span>安安<small>在线</small></span>${icon('message')}</div><div class="demo-alphabet">X</div><div class="demo-contact"><span class="demo-avatar">满</span><span>小满<small>慢慢说，我在听。</small></span>${icon('message')}</div><div class="demo-alphabet">#</div><div class="demo-contact"><span class="demo-avatar">木</span><span>木木<small>勿扰</small></span>${icon('message')}</div>`;
}

function renderDemo(mode) {
  clearTimeout(starTimer);
  demo.mode = mode;
  const renderers = {writing:writingDemo, stickers:stickersDemo, rooms:roomsDemo, profile:profileDemo, settings:settingsDemo, history:historyDemo, media:mediaDemo, friends:friendsDemo};
  $('#demo-screen').innerHTML = (renderers[mode] || writingDemo)();
  const activeTab = ['writing','stickers','rooms','profile'].includes(mode) ? mode : null;
  document.querySelectorAll('[data-demo]').forEach(button => button.setAttribute('aria-selected', String(button.dataset.demo === activeTab)));
  $('#demo-screen').setAttribute('role', activeTab ? 'tabpanel' : 'region');
  if (activeTab) { $('#demo-screen').setAttribute('aria-labelledby', `demo-tab-${activeTab}`); $('#demo-screen').removeAttribute('aria-label'); }
  else { $('#demo-screen').removeAttribute('aria-labelledby'); $('#demo-screen').setAttribute('aria-label', '所选功能领域示意'); }
  const messages = {writing:demo.private ? '自己先写中：对方暂时看不见你的草稿。' : `对方此刻看到：${demo.text || '等你写下第一句话…'}`, stickers:'点击表情预览，再把心情送到纸页。', rooms:'临时房间只属于这次交流，结束后不留入口。', profile:'试试八种背景色，或点击日历查看示例计数。', settings:'状态与提醒是本地示意，不会修改实际账号。', history:'这里只展示虚构文字与你在此示意中发送的句子。', media:'附件均为流程示意，不获取真实位置、录音或图片。', friends:'支持申请确认、字母分组、搜索与授权资料展示。'};
  feedback(messages[mode] || messages.writing);
}

function showStars() {
  const area = $('#demo-peer');
  if (!area) return;
  area.querySelectorAll('.demo-star').forEach(node => node.remove());
  for (let i = 0; i < 6; i++) {
    const star = document.createElement('span');
    star.className = 'demo-star'; star.textContent = '✧'; star.setAttribute('aria-hidden','true');
    star.style.left = `${46 + (i % 3) * 15}%`; star.style.top = `${70 + (i % 2) * 18}px`; star.style.animationDelay = `${i * 65}ms`;
    area.append(star);
  }
  feedback('星光已递到对方纸页 · 不生成消息或未读。');
  starTimer = setTimeout(() => { area.querySelectorAll('.demo-star').forEach(node => node.remove()); }, 2000);
}

function handleDemoAction(action) {
  if (action === 'highlight') {
    demo.highlight = !demo.highlight;
    $('#demo-peer').classList.toggle('highlight', demo.highlight);
    $('[data-demo-action="highlight"]').setAttribute('aria-pressed', String(demo.highlight));
    feedback(demo.highlight ? '示意：为文字加一笔淡黄荧光。实际使用时先选中文字。' : '已清除示例荧光标记。');
  } else if (action === 'star') showStars();
  else if (action === 'stickers' || action === 'media') renderDemo(action);
  else if (action === 'send-sticker') {
    const sticker = STICKERS.find(item => item.id === demo.sticker);
    renderDemo('writing');
    const img = document.createElement('img');
    img.className = 'demo-sticker-float'; img.src = `./assets/stickers/${sticker.file}`; img.alt = `送出的${sticker.label}贴纸`;
    $('#demo-peer').append(img);
    feedback(`“${sticker.label}”已送到示例纸页，正在写的文字保持原样。`);
  } else if (action === 'room-next') {
    demo.room = demo.room === 'waiting' ? 'connected' : demo.room === 'connected' ? 'ended' : 'waiting';
    renderDemo('rooms');
    feedback(demo.room === 'ended' ? '示例房间已结束：双方内容与入口清理。' : demo.room === 'connected' ? '房主已确认：第二人加入，邀请码立即失效。' : '新示例房间已准备好，等待第二个人。');
  }
}

function bindEvents() {
  document.addEventListener('click', event => {
    const moduleButton = event.target.closest('[data-module]');
    if (moduleButton) {
      state.module = moduleButton.dataset.module;
      state.query = ''; $('#feature-search').value = '';
      renderCatalog(); $('#catalog').scrollIntoView({block:'start'});
    }
    const featureButton = event.target.closest('[data-feature]');
    if (featureButton) showDetail(featureButton.dataset.feature);
    const demoButton = event.target.closest('[data-demo]');
    if (demoButton) renderDemo(demoButton.dataset.demo);
    const detailDemo = event.target.closest('[data-detail-demo]');
    if (detailDemo) { closeDetail(); renderDemo(detailDemo.dataset.detailDemo); $('.demo-composition').scrollIntoView({block:'center'}); }
    const demoAction = event.target.closest('[data-demo-action]');
    if (demoAction) handleDemoAction(demoAction.dataset.demoAction);
    const packButton = event.target.closest('[data-pack]');
    if (packButton) { demo.pack = packButton.dataset.pack; demo.sticker = `${demo.pack}-hug`; renderDemo('stickers'); }
    const stickerButton = event.target.closest('[data-sticker]');
    if (stickerButton) { demo.sticker = stickerButton.dataset.sticker; renderDemo('stickers'); }
    const colorButton = event.target.closest('[data-cover-color]');
    if (colorButton) {
      demo.color = colorButton.dataset.coverColor;
      $('#profile-demo-cover').style.background = demo.color;
      document.querySelectorAll('[data-cover-color]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.coverColor === demo.color)));
      feedback(`示例背景已切换为${colorButton.getAttribute('aria-label').replace('背景','')}，实际主页需要确认保存。`);
    }
    const dayButton = event.target.closest('[data-calendar-day]');
    if (dayButton) feedback(`示例第 ${dayButton.dataset.calendarDay} 天：${dayButton.dataset.calendarCount} 条正式消息。这里不展示真实聊天数据。`);
    const presenceButton = event.target.closest('[data-presence]');
    if (presenceButton) { demo.presence = presenceButton.dataset.presence; if (demo.presence !== 'online') demo.notifications = false; renderDemo('settings'); }
    const mediaButton = event.target.closest('[data-media-demo]');
    if (mediaButton) {
      const values = {image:['本地图片 → 预览 → 确认发送','每条最多 9 张，支持 PNG / JPEG / WebP'],camera:['系统相机 → 拍摄 → 预览','主动点击后请求相机权限'],voice:['录音 → 试听 / 取消 → 发送','最长 60 秒；此示意不会打开麦克风'],location:['单次定位 → 坐标预览 → 确认','此示意不会请求位置权限']};
      const [label, note] = values[mediaButton.dataset.mediaDemo];
      $('#demo-media-preview').innerHTML = `<div>${icon(mediaButton.dataset.mediaDemo)}<div>${label}</div><small>${note}</small></div>`;
    }
  });
  $('#feature-search').addEventListener('input', event => { state.query = event.target.value; renderCatalog(); });
  $('#platform-filter').addEventListener('change', event => { state.platform = event.target.value; renderCatalog(); });
  $('#view-cards').addEventListener('click', () => { state.view = 'cards'; renderCatalog(); });
  $('#view-list').addEventListener('click', () => { state.view = 'list'; renderCatalog(); });
  $('#reset-filters').addEventListener('click', resetFilters);
  $('#empty-reset').addEventListener('click', resetFilters);
  $('#boundary-nav').addEventListener('click', () => $('#boundaries').scrollIntoView({block:'start'}));
  $('#try-writing').addEventListener('click', () => { renderDemo('writing'); $('.demo-composition').scrollIntoView({block:'center'}); $('#demo-writing-input').focus({preventScroll:true}); });
  $('#close-detail').addEventListener('click', closeDetail);
  $('#feature-dialog').addEventListener('close', () => { if (returnFocus?.isConnected) returnFocus.focus({preventScroll:true}); });
  $('#feature-dialog').addEventListener('click', event => {
    if (event.target !== $('#feature-dialog')) return;
    const bounds = event.target.getBoundingClientRect();
    if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) closeDetail();
  });
  $('#demo-screen').addEventListener('input', event => {
    if (event.target.id === 'demo-writing-input') {
      demo.text = event.target.value;
      feedback(demo.private ? '自己先写中：草稿暂不共享，正式发送后对方才可见。' : `对方此刻看到：${demo.text || '等你写下第一句话…'}`);
    }
    if (event.target.id === 'demo-history-search') {
      const messages = demo.sent.length ? demo.sent.slice(-3) : ['我想把今天的好心情，分你一点。','那就把这句话，留在这一页。'];
      const items = messages.filter(text => text.includes(event.target.value));
      $('#demo-history-messages').innerHTML = items.length ? items.map(text => `<p class="history-mine"><small>我</small>${escapeHTML(text)}</p>`).join('') : '<p class="demo-subtitle">没有匹配的示例记录。</p>';
    }
  });
  $('#demo-screen').addEventListener('click', event => {
    if (event.target.closest('#demo-private')) {
      demo.private = !demo.private;
      $('#demo-private').setAttribute('aria-pressed',String(demo.private));
      $('#demo-private').textContent = demo.private ? '恢复共享' : '自己先写';
      feedback(demo.private ? '自己先写中：草稿暂不共享，正式发送后对方才可见。' : `共享已恢复，对方此刻看到：${demo.text || '等你写下第一句话…'}`);
    }
    if (event.target.closest('#demo-send')) {
      if (!demo.text.trim()) { toast('先写下一句话，再体验发送。'); $('#demo-writing-input').focus(); return; }
      demo.sent.push(demo.text); demo.sent = demo.sent.slice(-8);
      const previous = demo.text; demo.text = ''; $('#demo-writing-input').value = '';
      feedback(`已留下：“${previous}” · 可以立即开始写下一句。`);
      $('#demo-writing-input').focus({preventScroll:true});
    }
    if (event.target.closest('#demo-notification') && demo.presence === 'online') {
      demo.notifications = !demo.notifications;
      $('#demo-notification').setAttribute('aria-checked',String(demo.notifications));
      feedback(demo.notifications ? '示意提醒已开启。实际原生端需系统授权和推送配置。' : '示意提醒已关闭。');
    }
  });
  document.addEventListener('keydown', event => {
    if (event.key === '/' && !event.ctrlKey && !event.metaKey && !event.altKey && !event.target.matches('input,textarea,select') && !$('#feature-dialog').open) { event.preventDefault(); $('#feature-search').focus(); $('#catalog').scrollIntoView({block:'start'}); }
  });
  $('.demo-tabs').addEventListener('keydown', event => {
    if (!['ArrowLeft','ArrowRight','Home','End'].includes(event.key)) return;
    const buttons = [...document.querySelectorAll('[data-demo]')], index = buttons.indexOf(event.target);
    if (index < 0) return;
    event.preventDefault();
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 : (index + (event.key === 'ArrowRight' ? 1 : -1) + buttons.length) % buttons.length;
    buttons[next].focus(); renderDemo(buttons[next].dataset.demo);
  });
}

init();
