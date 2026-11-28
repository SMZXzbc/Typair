const MAX_INTERESTS = 5;
const MAX_CHAT_PREFERENCES = 60;

const GROUPS = {
  identity: { title: '名字与签名', fields: ['nickname', 'bio'] },
  basics: { title: '基本资料', icon: 'user', fields: ['gender', 'birthday', 'region'] },
  schoolWork: { title: '学校与职业', icon: 'people', fields: ['school', 'occupation'] },
  interests: { title: '爱好与聊天偏好', icon: 'chat', fields: ['interests', 'chatPreferences'] },
  privacy: { title: '展示设置', icon: 'eye' },
  avatar: { title: '编辑头像' },
  cover: { title: '编辑背景图' }
};
const FIELDS = {
  nickname: { label: '名字', limit: 32 },
  bio: { label: '个性签名', limit: 200, multiline: true },
  gender: { label: '性别' },
  birthday: { label: '生日' },
  region: { label: '地区', limit: 80 },
  school: { label: '学校', limit: 80 },
  occupation: { label: '职业', limit: 40 },
  interests: { label: '爱好', limit: 260 },
  chatPreferences: { label: '聊天偏好', limit: MAX_CHAT_PREFERENCES, multiline: true }
};
const SCOPES = [['public', '所有登录用户'], ['friends', '好友'], ['self', '仅自己']];
const TAGS = { gender: '性别', age: '年龄', school: '学校', region: '地区', occupation: '职业', interests: '爱好' };
const displayDefaults = { gender: true, age: true, school: false, region: false, occupation: false, interests: true };

function fieldValue(draft, key) {
  if (key === 'nickname' || key === 'avatar') return draft.user[key];
  if (key === 'interests') return draft.interests.join('，');
  return draft[key] ?? '';
}

export class ProfileEditor {
  constructor(social) {
    this.ui = social;
    document.addEventListener('input', ({target}) => {
      if (target.id !== 'social-chatPreferences') return;
      document.getElementById('profile-chat-preferences-count').textContent = `${target.value.length} / ${MAX_CHAT_PREFERENCES} 字`;
    });
  }

  open(profile) {
    const draft = structuredClone(profile);
    draft.display = { ...displayDefaults, ...draft.display };
    draft.visibility = { ...draft.visibility };
    this.overview(draft);
  }

  overview(draft) {
    const ui = this.ui;
    const summaries = {
      basics: [draft.gender, draft.birthday || (draft.age != null ? `${draft.age} 岁` : ''), draft.region],
      schoolWork: [draft.school, draft.occupation],
      interests: [draft.interests.join('、'), draft.chatPreferences],
      privacy: ['标签与可见范围']
    };
    const rows = Object.entries(summaries).map(([key, values]) => {
      const { title, icon } = GROUPS[key];
      const summary = values.filter(Boolean).join(' · ') || '未填写';
      return ui.btn('profile-field', `<span class="edit-profile-icon">${ui.icon(icon)}</span>
        <span class="edit-profile-row-copy"><strong>${title}</strong><span>${ui.h(summary)}</span></span>${ui.icon('chevron')}`,
        `data-field="${key}"`, 'edit-profile-row');
    }).join('');
    const { nickname, username } = draft.user;
    const identity = `<span class="edit-profile-name"><strong>${ui.h(nickname)}</strong><span>Typair ID · ${ui.h(username)}</span></span>
      <span class="edit-profile-bio">${ui.h(draft.bio || '添加个性签名')}</span>`;
    const body = `<form id="profile-overview-form" data-social-form="profile">
      <div class="edit-profile-card">
        <div class="edit-profile-cover">
          ${ui.image(draft.coverMediaId, 'edit-profile-cover-image', '')}
          ${ui.btn('profile-field', '换背景', 'data-field="cover" aria-label="更换背景图"', 'edit-profile-cover-button')}
        </div>
        <div class="edit-profile-identity">
          ${ui.btn('profile-field', `${ui.person({ ...draft.user, avatarMediaId: draft.avatarMediaId }, 'large')}<span class="avatar-camera">${ui.icon('camera')}</span>`, 'data-field="avatar" aria-label="更换头像"', 'edit-avatar-button')}
          ${ui.btn('profile-field', `<span class="edit-profile-identity-copy" id="profile-edit-identity">${identity}</span>${ui.icon('chevron')}`, 'data-field="identity" aria-label="编辑名字与签名" aria-describedby="profile-edit-identity"', 'edit-profile-identity-button')}
        </div>
      </div>
      <div class="edit-profile-group edit-profile-index">${rows}</div>
      <p class="inline-error" data-social-error role="alert"></p>
      <button type="submit" class="primary full profile-save-all">完成</button>
    </form>`;
    ui.openEditor('编辑资料', body, { profileScreen: true, draft, right: ui.btn('profile-preview', '预览', '', 'profile-header-link') });
  }

  scope(key, label, draft) {
    return `<label class="profile-scope-row"><span>${label}</span><select class="field" name="visibility_${key}">${SCOPES.map(([value, text]) =>
      `<option value="${value}" ${(draft.visibility[key] || 'friends') === value ? 'selected' : ''}>${text}</option>`).join('')}</select></label>`;
  }

  privacy(draft) {
    const scopes = ['bio', 'chatPreferences', 'online'].map(key =>
      this.scope(key, key === 'online' ? '在线状态' : FIELDS[key].label, draft)).join('');
    const tags = Object.entries(TAGS).map(([key, label]) => {
      const available = key !== 'age' || draft.age != null || Boolean(draft.birthday);
      return `<div class="profile-tag-setting">
        <label class="profile-display-row"><span>展示${label}标签</span><input type="checkbox" role="switch" name="display_${key}" ${available && draft.display[key] ? 'checked' : ''} ${available ? '' : 'disabled'}></label>
        ${this.scope(key, `${label}标签的可见范围`, draft)}
      </div>`;
    }).join('');
    return `<h3 class="profile-section-caption">可见范围</h3><div class="edit-profile-group">${scopes}</div>
      <h3 class="profile-section-caption">主页标签</h3><div class="edit-profile-group profile-tag-settings">${tags}</div>`;
  }

  fieldInput(draft, key) {
    const ui = this.ui, { label, limit, multiline } = FIELDS[key], value = fieldValue(draft, key);
    if (key === 'gender') {
      const choices = [...new Set(['', '男', '女', '其他', '不透露', value])];
      return `<label class="field-label" for="social-gender">${label}</label><select class="field" id="social-gender" name="gender">${choices.map(choice =>
        `<option value="${ui.h(choice)}" ${value === choice ? 'selected' : ''}>${ui.h(choice || '不填写')}</option>`).join('')}</select>`;
    }
    if (key === 'birthday') {
      const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
      const legacyAge = !value && draft.age != null ? `当前记录的年龄为 ${ui.h(draft.age)} 岁。 ` : '';
      return ui.field(key, label, value, `max="${today}" aria-describedby="profile-birthday-note"`, 'date') +
        `<p class="profile-field-note" id="profile-birthday-note">${legacyAge}完整生日仅自己可见，主页可以展示年龄。</p>`;
    }
    const attributes = `maxlength="${limit}"`;
    if (key === 'chatPreferences') {
      const count = value.replace(/\r\n?/g, '\n').length;
      return ui.textarea(key, label, value, `maxlength="${Math.max(limit, count)}" rows="3" aria-describedby="profile-chat-preferences-count"`) +
        `<p class="profile-field-note" id="profile-chat-preferences-count">${count} / ${limit} 字</p>`;
    }
    if (multiline) return ui.textarea(key, label, value, attributes + ' rows="3"');
    if (key === 'interests') {
      return ui.field(key, label, value, attributes + ' aria-describedby="profile-interests-note"') +
        `<p class="profile-field-note" id="profile-interests-note">用逗号分隔，最多 ${MAX_INTERESTS} 个爱好，每个不超过 20 字。</p>`;
    }
    return ui.field(key, label, value, attributes + (key === 'nickname' ? ' required' : ''));
  }

  field(draft, key) {
    const ui = this.ui, group = GROUPS[key];
    if (!group) return;
    let content;
    if (key === 'avatar' || key === 'cover') {
      const avatar = key === 'avatar';
      const mediaKey = key + 'MediaId';
      content = `<div class="edit-profile-group profile-image-edit">${ui.mediaField(mediaKey, avatar ? '上传头像' : '上传背景图', [draft[mediaKey]], key, 1)}
        ${avatar ? ui.field('avatar', '备用头像文字或表情', draft.user.avatar, 'required maxlength="16"') : ui.coverPalette() + this.scope('cover', '谁可以看见背景图', draft)}</div>`;
    } else if (key === 'privacy') {
      content = this.privacy(draft);
    } else {
      content = `<div class="edit-profile-group profile-field-input">${group.fields.map(name => `<div>${this.fieldInput(draft, name)}</div>`).join('')}</div>`;
    }
    const body = `<form id="profile-field-form" data-social-form="profile-field" data-field="${key}">${content}<p class="inline-error" data-social-error role="alert"></p></form>`;
    const right = '<button type="submit" form="profile-field-form" name="save" class="profile-field-save">保存</button>';
    ui.openEditor(group.title, body, { profileScreen: true, profileSubview: true, draft, right });
  }

  patch(form, draft) {
    const key = form.dataset.field;
    const values = Object.fromEntries(new FormData(form));
    const patch = {};
    const keys = key === 'avatar' ? ['avatar', 'avatarMediaId'] : key === 'cover' ? ['coverMediaId'] : GROUPS[key].fields || [];
    for (const name of keys) {
      const value = values[name].trim();
      if (value === fieldValue(draft, name).trim().replace(/\r\n?/g, '\n')) continue;
      if (name === 'interests') {
        const interests = [...new Set(value.split(/[,，]/).map(item => item.trim()).filter(Boolean))];
        if (interests.length > MAX_INTERESTS || interests.some(item => item.length > 20)) throw new Error(`最多填写 ${MAX_INTERESTS} 个爱好，每个不超过 20 字。`);
        patch.interests = interests;
      } else {
        if (name === 'chatPreferences' && value.length > MAX_CHAT_PREFERENCES) throw new Error(`聊天偏好最多填写 ${MAX_CHAT_PREFERENCES} 字。`);
        patch[name] = value;
      }
    }
    for (const [name, value] of Object.entries(values)) {
      if (!name.startsWith('visibility_')) continue;
      const field = name.slice('visibility_'.length);
      if (value !== (draft.visibility[field] || 'friends')) (patch.visibility ??= {})[field] = value;
    }
    if (key === 'privacy') {
      for (const name of Object.keys(TAGS)) {
        const control = form.elements.namedItem('display_' + name);
        if (!control.disabled && control.checked !== Boolean(draft.display[name])) (patch.display ??= {})[name] = control.checked;
      }
    }
    return patch;
  }

  async saveField(form) {
    const ui = this.ui, modal = ui.modal, token = ui.token(), navigation = ui.navigationKey();
    if (modal.saving) return;
    const patch = this.patch(form, modal.draft);
    if (!Object.keys(patch).length) {
      this.overview(modal.draft);
      return;
    }
    const save = form.elements.namedItem('save');
    const errorNode = form.querySelector('[data-social-error]');
    errorNode.textContent = '';
    modal.saving = true;
    save.disabled = true;
    save.setAttribute('aria-busy', 'true');
    try {
      const profile = await ui.api('/social/profile', { method: 'POST', body: patch });
      if (token !== ui.token()) return;
      if (ui.profile?.user.id === profile.user.id) ui.profile = profile;
      ui.ownProfile = profile;
      ui.state.me = profile.user;
      if (ui.modal) ui.dirty = true;
      else ui.redraw();
      if (ui.modal === modal && navigation === ui.navigationKey()) this.overview(profile);
      ui.refreshBootstrap({ quiet: true });
    } catch (error) {
      if (ui.modal === modal && navigation === ui.navigationKey() && token === ui.token()) ui.showError(error);
    } finally {
      modal.saving = false;
      if (save.isConnected) {
        save.disabled = false;
        save.removeAttribute('aria-busy');
      }
    }
  }

  action(action, button) {
    const draft = this.ui.modal?.draft;
    if (!draft) return;
    if (action === 'profile-field') this.field(draft, button.dataset.field);
    if (action === 'profile-overview') this.overview(draft);
    if (action === 'profile-preview') this.ui.openEditor('主页预览', this.ui.profileHTML(draft, true), { profileScreen: true, profileSubview: true, draft });
  }
}
