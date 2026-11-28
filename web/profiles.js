import { MediaViewer } from './media-viewer.js';
import { presenceLabel } from './account-presence.js';
import { PrivateMediaCache } from './private-media-cache.js';
import { ProfileEditor } from './profile-editor.js';
import { profileBody } from './profile-home.js';
import { calendarHTML, closeCalendarDetail, focusCalendarDay, toggleCalendarDetail } from './chat-calendar.js';
import { ImageCropper } from './image-crop.js';
import { COVER_ASPECT, COVER_COLORS, solidCover } from './profile-backgrounds.js';
export class ProfileUI {
  constructor(bridge) {
    Object.assign(this,bridge);this.profileEditing=new ProfileEditor(this);
    this.page='profile';this.pageId='';this.authorId='';this.profile=null;this.ownProfile=null;this.summary={};
    this.loading=false;this.error='';this.serial=0;this.profileRequest=0;this.editorRequest=0;this.modal=null;this.dirty=false;
    this.returnHome=null;this.profileStack=[];this.observedImages=new Set();this.visibleImages=new Map();
    this.mediaCache=new PrivateMediaCache({token:()=>this.token(),maxEntries:32,maxBytes:16*1024*1024});
    this.thumbnails=new PrivateMediaCache({token:()=>this.token(),maxEntries:48,maxBytes:8*1024*1024,path:id=>'/api/social/media/'+encodeURIComponent(id)+'?edge=256'});
    this.viewer=new MediaViewer({container:document.querySelector('.device'),load:id=>this.mediaURL(id),session:()=>this.token(),motion:this.motion});
    this.mediaObserver=new IntersectionObserver(entries=>{for(const entry of entries){const img=entry.target;if(entry.isIntersecting&&img.isConnected){this.visibleImages.set(img,img.dataset.mediaId);this.loadThumbnail(img);}else this.visibleImages.delete(img);}this.retainMedia();},{rootMargin:'120px'});
    document.addEventListener('click',event=>{
      if(!event.target.closest('.calendar-day'))closeCalendarDetail();
      const img=event.target.closest('img[data-media-view]');if(img){event.preventDefault();event.stopImmediatePropagation();this.viewImage(img);return;}const button=event.target.closest('[data-social-action]');if(button){event.preventDefault();event.stopPropagation();this.action(button).catch(error=>this.showError(error));}else if(!event.target.closest('button')&&event.target.closest('.profile-hero')?.querySelector('.profile-cover:not(:disabled)')){this.openProfilePhoto(this.profile,'cover');}
    });
    document.addEventListener('scroll',event=>{
      if(event.target instanceof Element&&event.target.matches('.calendar-scroll'))closeCalendarDetail(event.target);
    },true);
    window.addEventListener('resize',()=>closeCalendarDetail());
    document.addEventListener('submit',event=>{if(event.target.matches('[data-social-form]')){event.preventDefault();this.submit(event.target).catch(error=>this.showError(error));}});
    document.addEventListener('change',event=>{if(event.target.matches('[data-social-file]'))this.selectImage(event.target).catch(error=>this.showError(error));});
    document.addEventListener('keydown',event=>{
      if(this.viewer.active)return;
      if(event.target.matches('.calendar-day')&&['ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(event.key)){
        event.preventDefault();
        const offset={ArrowUp:-1,ArrowDown:1,ArrowLeft:-7,ArrowRight:7}[event.key];
        const date=new Date(Date.parse(event.target.dataset.date+'T00:00:00Z')+offset*86400000).toISOString().slice(0,10);
        const scroll=event.target.closest('.calendar-scroll');
        const next=scroll.querySelector(`.calendar-day[data-date="${date}"]:not(:disabled)`);
        if(next){closeCalendarDetail(scroll);focusCalendarDay(next);}
        return;
      }
      if((event.key==='Enter'||event.key===' ')&&event.target.matches('img[data-media-view]')){event.preventDefault();this.viewImage(event.target);return;}
      if(event.key==='Escape'){if(closeCalendarDetail()){event.preventDefault();return;}if(this.crop)this.closeCrop();else if(this.modal?.profileSubview)this.profileEditing.overview(this.modal.draft);else if(this.modal)this.closeEditor();}
      if(event.key==='Tab'&&(this.crop||this.modal)){const root=document.getElementById(this.crop?'crop-root':'social-modal-root'),items=[...root.querySelectorAll('button:not(:disabled),input:not([type=hidden]):not([type=file]),textarea,select')].filter(node=>node.getClientRects().length),first=items[0],last=items.at(-1);if(event.shiftKey&&document.activeElement===first){event.preventDefault();last?.focus();}else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first?.focus();}}
    });
  }
  reset() {this.cancel();this.profile=null;this.ownProfile=null;this.pageId='';this.returnHome=null;this.profileStack=[];this.closeEditor(false);this.viewer.close(false);this.clearMedia();clearTimeout(this.statusTimer);this.mediaObserver.disconnect();this.observedImages.clear();this.visibleImages.clear();}
  cancel() {clearTimeout(this.midnightTimer);clearTimeout(this.calendarTimer);this.calendarTimer=null;++this.serial;++this.profileRequest;++this.editorRequest;this.readController?.abort();this.loading=false;}
  btn(action,text,data='',cls='secondary'){return '<button type="button" class="'+cls+'" data-social-action="'+action+'" '+data+'>'+text+'</button>';}
  header(title) {return '<header class="topbar social-topbar">'+this.btn('back',this.icon('back'),'aria-label="返回"','icon-btn')+'<h1>'+this.h(title)+'</h1></header>';}
  render(){const left=this.app.querySelector('.calendar-scroll')?.scrollLeft;this.app.innerHTML=this.profileHTML();const scroll=this.app.querySelector('.calendar-scroll');if(scroll&&this.calendarRange==='year')scroll.scrollLeft=left??scroll.scrollWidth;this.armCalendar(this.profile?.chatCalendar);this.hydrate(this.app);this.animatePage();}
  armCalendar(data){clearTimeout(this.midnightTimer);if(!data?.today||data.scope==='unavailable')return;const delay=Date.parse(data.today+'T00:00:00+08:00')+86400000-Date.now();this.midnightTimer=setTimeout(()=>{if(this.state.view!=='social')return;if(this.modal)this.dirty=true;else this.refresh();},Math.max(100,delay+100));}
  redraw(){if(this.state.view==='social')this.render();else this.renderApp();}
  calendarChanged(){if(this.state.view!=='social')return;if(this.modal){this.dirty=true;return;}if(this.calendarTimer)return;this.calendarTimer=setTimeout(()=>{this.calendarTimer=null;if(this.state.view==='social')this.refresh();},350);}
  async show(page,id=''){
    if(page!=='profile')return;
    if(this.state.view==='home'){const scroller=this.app.querySelector('.page-content');this.returnHome={tab:this.state.tab,top:scroller?.scrollTop||0};this.profileStack=[];}
    else if(this.pageId&&this.pageId!==id)this.profileStack.push({id:this.pageId,profile:this.profile,top:this.app.querySelector('.social-scroll')?.scrollTop||0});
    this.cancel();this.closeEditor(false);this.away();this.calendarRange='quarter';this.page='profile';this.pageId=id||this.state.me.id;this.profile=null;this.error='';this.loading=true;this.render();await this.refresh();
  }
  async refresh(){
    if(this.state.view!=='social'||!this.pageId)return;
    this.readController?.abort();const controller=new AbortController();this.readController=controller;
    const serial=++this.serial,token=this.token(),navigation=this.navigationKey(),id=this.pageId;this.loading=true;
    try{const profile=await this.api('/social/profiles/'+encodeURIComponent(id),{signal:controller.signal});if(serial!==this.serial||token!==this.token()||navigation!==this.navigationKey()||this.state.view!=='social')return;this.profile=profile;if(id===this.state.me.id)this.ownProfile=profile;this.error='';if(this.modal)this.dirty=true;else{const top=this.app.querySelector('.social-scroll')?.scrollTop||0;this.render();const scroll=this.app.querySelector('.social-scroll');if(scroll)scroll.scrollTop=top;}}
    catch(error){if(serial===this.serial&&token===this.token()&&navigation===this.navigationKey()&&error.name!=='AbortError'){this.error=error.message;this.redraw();}}
    finally{if(serial===this.serial){this.loading=false;this.animatePage();}}
  }
  invalidate({accessChanged=true}={}){if(accessChanged){this.viewer.close(false);if(this.modal?.photoScreen&&!this.modal.photoOwn)this.closeEditor(false);this.clearMedia();if(this.profile?.user.id!==this.state.me?.id){this.profile=null;if(this.state.view==='social'&&!this.modal)this.render();}}if(this.state.view==='social')this.refresh();}
  back(){
    this.cancel();this.closeEditor(false);this.viewer.close(false);
    const previous=this.profileStack.pop();if(previous){this.pageId=previous.id;this.profile=previous.profile;this.away();this.render();const scroll=this.app.querySelector('.social-scroll');if(scroll)scroll.scrollTop=previous.top;if(!this.profile)this.refresh();return;}
    const destination=this.returnHome||{tab:'chats',top:0};this.returnHome=null;this.home(destination.tab);const scroll=this.app.querySelector('.page-content');if(scroll)scroll.scrollTop=destination.top;
  }
  stashDraft() {}
  h(v) { return this.escape(v); }
  token() { return this.state.token; }
  clearMedia() {
    this.mediaCache.clear(); this.thumbnails.clear();
  }
  async mediaURL(id) {
    this.retainMedia();
    return this.mediaCache.get(id);
  }
  retainMedia() {
    const ids = [];
    for (const [img, id] of this.visibleImages) {
      if (img.isConnected) ids.push(id); else this.visibleImages.delete(img);
    }
    if (this.viewer.active) ids.push(this.viewer.active.ids[this.viewer.active.index]);
    this.thumbnails.retain(ids);
    const full=[...this.visibleImages].filter(([img])=>img.isConnected&&img.hasAttribute('data-full-image')).map(([,id])=>id);
    this.mediaCache.retain(this.viewer.active?[...full,this.viewer.active.ids[this.viewer.active.index]]:full);
  }
  loadThumbnail(img) {
    this.retainMedia();
    const cache=img.hasAttribute('data-full-image')?this.mediaCache:this.thumbnails;
    const id = img.dataset.mediaId, generation = cache.generation, token = this.token();
    const current = () => img.isConnected && img.dataset.mediaId === id && generation === cache.generation && token === this.token();
    cache.get(id).then(url => {
      if (!url || !current()) return;
      img.src = url; img.alt = img.dataset.originalAlt || img.alt; img.classList.add('loaded'); img.classList.remove('unavailable');
    }).catch(() => {
      if (!current()) return;
      img.alt = '图片已不可访问'; img.classList.add('unavailable'); img.removeAttribute('src');
    });
  }
  hydrate(root = document) {
    for (const img of this.observedImages) if (!img.isConnected) { this.mediaObserver?.unobserve(img); this.observedImages.delete(img); this.visibleImages.delete(img); }
    for (const img of root.querySelectorAll('img[data-media-id]')) {
      const id = img.dataset.mediaId;
      if (!id) continue;
      if (img.dataset.originalAlt === undefined) img.dataset.originalAlt = img.alt;
      if (img.closest('.post-media,.media-previews,.profile-cover,.profile-identity') && !img.closest('[data-social-action="profile-photo"]')) {
        img.dataset.mediaView = ''; img.tabIndex = 0; img.setAttribute('role', 'button');
        img.setAttribute('aria-label', `${img.alt || '图片'}，查看大图`);
      }
      if (!this.mediaObserver) this.loadThumbnail(img);
      else {
        if (!this.observedImages.has(img)) { this.observedImages.add(img); this.mediaObserver.observe(img); }
        if (this.visibleImages.has(img)) this.loadThumbnail(img);
      }
    }
    this.retainMedia();
  }
  viewImage(img) {
    const group = img.closest('.post-media,.media-previews');
    const ids = group ? [...group.querySelectorAll('img[data-media-id]')].map(node => node.dataset.mediaId) : [img.dataset.mediaId];
    this.viewer.open(ids, img.dataset.mediaId, img);
  }
  image(id, cls = '', alt = '资料图片', full = false) { return id ? `<img class="private-image ${cls}" data-media-id="${this.h(id)}" ${full?'data-full-image':''} alt="${this.h(alt)}" loading="lazy">` : ''; }
  person(user, cls = '') { return user?.avatarMediaId ? `<span class="avatar ${cls}">${this.image(user.avatarMediaId, '', `${user.nickname}的头像`)}</span>` : this.avatar(user, cls); }
  profileHTML(p = this.profile, preview = false) {
    if (!p) return this.header('个人主页', '', true) + `<div class="social-state">${this.h(this.error || '正在读取资料…')}</div>`;
    const u = p.user; const own = u.id === this.state.me.id;
    const network = typeof p.online === 'boolean' ? `<span class="network-status ${p.online ? 'is-online' : ''} ${u.presence === 'dnd' ? 'is-dnd' : ''}"><i aria-hidden="true"></i>${own ? presenceLabel(this.state.me,this.state.connected) : u.presence === 'dnd' ? '勿扰' : p.online ? '在线' : '暂未在线'}</span>` : '';
    const display = p.display || {};
    const facts = [display.gender !== false && p.gender ? this.h(p.gender) : '', display.age !== false && p.age !== null && p.age !== undefined ? `${this.h(p.age)} 岁` : '', ...['school','region','occupation'].filter(key => display[key] && p[key]).map(key => this.h(p[key]))].filter(Boolean);
    return `<section class="social-scroll profile-page profile-hub" aria-label="${own ? '我的主页' : `${this.h(u.nickname)}的主页`}">
      <div class="profile-hero">
      <div class="profile-hero-content">
      ${preview ? '' : `<header class="profile-cover-tools">${this.btn('back', this.icon('back'), 'aria-label="关闭个人主页"', 'profile-close')}<h1>${own ? '我的主页' : '个人主页'}</h1><div>${own ? `${this.btn('edit-profile', `${this.icon('edit')}<span>编辑主页</span>`, '', 'profile-edit-button')}<button type="button" class="profile-close profile-settings-button" data-action="open-settings" aria-label="设置" title="设置">${this.icon('settings')}</button>` : ''}</div></header>`}
      <section class="profile-summary-card" aria-label="个人资料">
        <div class="profile-identity">${preview?this.person({...u,avatarMediaId:p.avatarMediaId},'large'):this.btn('profile-photo',this.person({...u,avatarMediaId:p.avatarMediaId},'large'),'data-kind="avatar" aria-label="查看头像"','profile-avatar-open')}<div class="profile-identity-copy"><h2>${this.h(u.nickname)}</h2><p class="profile-account-id">Typair ID：${this.h(u.username)}</p>${network}</div></div>
        ${p.bio ? `<p class="profile-bio">${this.h(p.bio)}</p>` : own && !preview ? '<p class="profile-bio-placeholder">用一句话介绍自己</p>' : ''}
        ${facts.length ? `<div class="profile-facts">${facts.map(f => `<span>${f}</span>`).join('')}</div>` : ''}
        ${display.interests !== false && p.interests?.length ? `<div class="interest-tags">${p.interests.map(t => `<span>${this.h(t)}</span>`).join('')}</div>` : ''}
        ${p.chatPreferences ? `<div class="profile-preferences"><strong>和我聊天时</strong><p>${this.h(p.chatPreferences)}</p></div>` : ''}
      </section>
      </div>
      <button type="button" class="profile-cover${p.coverMediaId ? ' has-cover' : ''}" ${preview?'tabindex="-1" disabled':'data-social-action="profile-photo" data-kind="cover" aria-label="查看背景图"'}>${this.image(p.coverMediaId, '', '个人封面',true)}</button>
      </div>
      ${profileBody(this,p,preview)}
      ${!own&&!preview?`<button type="button" class="text-btn block-profile-entry" data-action="block-user" data-user-id="${this.h(u.id)}" data-user-name="${this.h(u.nickname)}">拉黑设置</button>`:''}
    </section>`;
  }
  async loadOwnProfile() {
    if(!this.state.me)return;const token=this.token(),id=this.state.me.id,request=this.profileRequest=(this.profileRequest||0)+1;
    try{const profile=await this.api(`/social/profiles/${id}`);if(token!==this.token()||this.state.me?.id!==id||request!==this.profileRequest)return;this.ownProfile=profile;
      clearTimeout(this.statusTimer);
    }catch{}
  }
  focusReturn(node = document.activeElement) {
    const button = node?.closest?.('button');
    const parent = button?.closest('#social-modal-root') ? this.modal?.focusReturn : null;
    if (parent) return parent;
    return { node, action: button?.dataset.socialAction, baseAction: button?.dataset.action, id: button?.dataset.id };
  }
  restoreFocus(target) {
    if (!target) return;
    const available = node => node?.isConnected && !node.closest('[inert]') && node.getClientRects().length;
    let node = target.node;
    if (!available(node)) node = [...this.app.querySelectorAll('button')].find(button =>
      (target.action ? button.dataset.socialAction === target.action : target.baseAction && button.dataset.action === target.baseAction) && button.dataset.id === target.id);
    if (available(node)) node.focus({ preventScroll: true });
  }
  openEditor(title, body, info = {}) {
    let root = document.getElementById('social-modal-root');
    const profileOverlay = info.profileScreen && this.modal?.profileScreen
      ? root?.querySelector('.profile-screen-overlay')
      : null;
    const focusReturn = profileOverlay || this.modal?.profileMenu ? this.modal.focusReturn : this.focusReturn();
    if (profileOverlay) {
      ++this.editorRequest;
      this.resetEditorEffects(root);
      this.closeCrop();
    } else {
      this.closeEditor(false);
      this.closeBaseModal();
      root = document.createElement('div');
      root.id = 'social-modal-root';
      document.querySelector('.device').append(root);
    }
    this.modal = { title, ...info, focusReturn, mutationId: this.uuid() };
    const modal = this.modal;
    if (info.profileScreen) {
      const screen = `<section class="profile-editor-screen" role="dialog" aria-modal="true" aria-label="${this.h(title)}"><header class="profile-edit-header">${this.btn(info.profileSubview ? 'profile-overview' : 'close-editor', this.icon('back'), 'aria-label="返回"', 'icon-btn')}<h2>${this.h(title)}</h2>${info.right || '<span class="profile-header-spacer"></span>'}</header><div class="profile-editor-body">${body}</div><p class="inline-error" data-social-error role="alert"></p></section>`;
      // Keep the opaque cover mounted when replacing the editor's contents.
      if (profileOverlay) profileOverlay.innerHTML = screen;
      else root.innerHTML = `<div class="modal-overlay profile-screen-overlay">${screen}</div>`;
    } else {
      root.innerHTML = info.photoScreen ? `<section class="profile-photo-screen" role="dialog" aria-modal="true" aria-label="${this.h(title)}大图"><header>${this.btn('close-editor',this.icon('close'),'aria-label="关闭大图"','photo-close')}<h2>${this.h(title)}</h2></header>${body}<p class="inline-error" data-social-error role="alert"></p></section>` : `<div class="modal-overlay social-overlay"><section class="modal social-modal" role="dialog" aria-modal="true" aria-label="${this.h(title)}"><div class="modal-grab"></div><header class="modal-header"><h2>${this.h(title)}</h2>${this.btn('close-editor', this.icon('close'), '', 'icon-btn')}</header>${body}<p class="inline-error" data-social-error role="alert"></p></section></div>`;
      this.motion.overlay(root);
    }
    this.hydrate(root); requestAnimationFrame(() => { if (this.modal === modal && root.isConnected) root.querySelector('input:not([type=hidden]):not([type=file]),textarea,select,button')?.focus({ preventScroll: true }); });
  }
  resetEditorEffects(root) {
    this.viewer.close(false);
    this.imageSelection = (this.imageSelection || 0) + 1;
    this.motion.cancelTree(root);
  }
  closeEditor(restoreFocus = true) {
    const focusReturn = this.modal?.focusReturn;
    const request = ++this.editorRequest, token = this.token(), navigation = this.navigationKey();
    const root = document.getElementById('social-modal-root');
    this.resetEditorEffects(root);
    root?.remove(); this.modal = null; this.closeCrop();
    const restore = () => {
      if (restoreFocus && request === this.editorRequest && token === this.token() && navigation === this.navigationKey() && !this.modal) this.restoreFocus(focusReturn);
    };
    if (this.dirty) {
      this.dirty = false;
      queueMicrotask(() => {
        if (token !== this.token() || navigation !== this.navigationKey()) return;
        this.redraw(); restore();
      });
    } else restore();
  }
  showError(error) {
    const node = document.querySelector('#social-modal-root [data-social-error]') || document.querySelector('[data-social-form] [data-social-error]');
    if (node) node.textContent = error.message || '操作未完成，请重试。'; else this.toast(error.message || '操作未完成，请重试。');
  }
  field(name, label, value = '', extra = '', type = 'text') { return `<label class="field-label" for="social-${name}">${label}</label><input class="field" id="social-${name}" name="${name}" type="${type}" value="${this.h(value ?? '')}" ${extra}>`; }
  textarea(name, label, value = '', extra = '') { return `<label class="field-label" for="social-${name}">${label}</label><textarea class="field" id="social-${name}" name="${name}" ${extra}>${this.h(value || '')}</textarea>`; }
  mediaField(name, label, ids = [], purpose = 'avatar', maximum = 6) {
    return `<fieldset class="media-field" data-media-field="${name}" data-maximum="${maximum}"><legend>${label}</legend><input type="hidden" name="${name}" value="${this.h(ids.filter(Boolean).join(','))}"><div class="media-previews">${ids.filter(Boolean).map(id => `<div data-media-preview="${this.h(id)}">${this.image(id)}${this.btn('remove-media', '×', `data-id="${this.h(id)}" data-field="${name}"`, 'remove-media')}</div>`).join('')}</div><label class="media-picker">＋ ${maximum === 1 ? '选择图片并裁剪' : '添加图片'}<input type="file" accept="image/png,image/jpeg,image/webp" data-social-file data-field="${name}" data-purpose="${purpose}"></label><small>图片由你主动选择，上传前可裁剪和调整。</small></fieldset>`;
  }
  localDateTime(value) { const d = new Date(value); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}T${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; }
  profileEditor(p) {
    this.profileEditing.open(p);
  }
  openProfilePhoto(profile,kind) {
    if(!profile)return;const own=profile.user.id===this.state.me?.id,key=kind==='cover'?'cover':'avatar',id=profile[key+'MediaId'];
    const body=`<div class="profile-photo-stage"><div class="profile-photo-image ${key==='avatar'?'is-avatar':'is-cover'}">${id?this.image(id,'',key==='avatar'?'头像大图':'背景图大图',true):`<span>${key==='avatar'?this.h(profile.user.avatar):'还没有背景图'}</span>`}</div></div>${own?`<div class="profile-photo-actions">${key==='cover'?this.coverPalette():''}<label class="profile-photo-change">${this.icon('camera')}<span>更换${key==='avatar'?'头像':'背景图'}</span><input type="file" accept="image/png,image/jpeg,image/webp" data-social-file data-field="${key}MediaId" data-purpose="${key}" aria-label="更换${key==='avatar'?'头像':'背景图'}"></label></div>`:''}`;
    this.openEditor(key==='avatar'?'头像':'背景图',body,{photoScreen:true,photoKind:key,photoOwn:own,draft:profile});
  }
  coverPalette() {
    return `<section class="cover-palette" aria-label="纯色背景"><p>也可以选一个纯色</p><div class="cover-color-grid">${COVER_COLORS.map(color=>this.btn('cover-color',`<i style="background:${color.value}"></i><span>${color.name}</span>`,`data-color="${color.value}" aria-label="${color.name}背景" aria-pressed="false"`,'cover-color')).join('')}</div><div class="cover-color-preview" hidden></div>${this.btn('use-cover-color','使用此颜色','disabled','use-cover-color')}</section>`;
  }
  selectCoverColor(button) {
    const modal=this.modal,color=COVER_COLORS.find(item=>item.value===button.dataset.color);if(!modal||modal.saving||!color)return;
    modal.coverColor=color.value;
    const root=button.closest('.cover-palette');root.querySelectorAll('.cover-color').forEach(node=>node.setAttribute('aria-pressed',String(node===button)));
    const preview=root.querySelector('.cover-color-preview');preview.hidden=false;preview.style.background=color.value;preview.textContent=color.name;
    root.querySelector('.use-cover-color').disabled=false;
    const image=modal.photoScreen?document.querySelector('.profile-photo-image'):document.querySelector('[data-media-field="coverMediaId"] .media-previews');
    if(image){image.style.background=color.value;for(const child of image.querySelectorAll('img'))child.hidden=true;if(modal.photoScreen)for(const child of image.children)child.hidden=true;}
  }
  resetCoverColor(){
    if(this.modal)this.modal.coverColor='';
    const field=document.querySelector('[data-media-field="coverMediaId"]'),image=field?.querySelector('.media-previews');if(image){image.style.background='';image.querySelectorAll('img').forEach(node=>node.hidden=false);}
    const palette=document.querySelector('.cover-palette');if(palette){palette.querySelectorAll('.cover-color').forEach(node=>node.setAttribute('aria-pressed','false'));palette.querySelector('.cover-color-preview').hidden=true;palette.querySelector('.use-cover-color').disabled=true;}
  }
  async useCoverColor(button) {
    const modal=this.modal,token=this.token(),color=modal?.coverColor;if(!color||modal.saving)return;
    const current=()=>this.modal===modal&&token===this.token();modal.saving=true;
    const controls=[...button.closest('.cover-palette').querySelectorAll('button'),...document.querySelectorAll('#social-modal-root input[type=file]')];controls.forEach(node=>node.disabled=true);
    try{
      const blob=await solidCover(color);if(!current())return;
      const media=await this.upload(blob,'cover',token);if(!current())return;
      if(modal.photoScreen&&modal.photoOwn){
        const profile=await this.api('/social/profile',{method:'POST',body:{coverMediaId:media.id}});if(!current())return;
        this.profile=profile;this.ownProfile=profile;this.state.me=profile.user;this.dirty=true;this.openProfilePhoto(profile,'cover');this.toast('背景已更新。');
      }else{
        const field=document.querySelector('[data-media-field="coverMediaId"]');if(!field)return;
        field.querySelector('input[type=hidden]').value=media.id;
        field.querySelector('.media-previews').innerHTML=`<div data-media-preview="${this.h(media.id)}">${this.image(media.id)}${this.btn('remove-media','×',`data-id="${this.h(media.id)}" data-field="coverMediaId"`,'remove-media')}</div>`;
        this.stashDraft(field.closest('form'));this.hydrate(field);this.toast('已选好颜色，点击保存即可应用。');
      }
    }finally{modal.saving=false;if(current())controls.forEach(node=>node.disabled=false);}
  }
  statusEditor(p) {
    const s = p.status || {};
    this.openEditor('设置此刻状态', `<form data-social-form="status">${this.field('text', '此刻状态', s.text, 'maxlength="100" placeholder="例如：正在看书，愿意慢慢聊"')}<label class="field-label" for="status-availability">聊天意愿</label><select class="field" id="status-availability" name="availability">${[['available','愿意聊聊'],['slow','慢回'],['busy','忙碌'],['dnd','请勿打扰']].map(([v,l]) => `<option value="${v}" ${s.availability === v ? 'selected' : ''}>${l}</option>`).join('')}</select>${this.field('expiresAt', '自动结束时间（可留空）', s.expiresAt ? this.localDateTime(s.expiresAt) : this.localDateTime(Date.now() + 3600000), '', 'datetime-local')}<p class="small-note">这表达你的聊天意愿，与网络连接和聊天页在场分别展示。</p><div class="form-actions">${this.btn('clear-status', '结束当前状态')}<button type="submit" class="primary">保存状态</button></div></form>`);
  }
  topicsEditor(p) {
    this.openEditor('管理“问我这个”', `<form data-social-form="topics"><p class="modal-description">最多三张，按下面顺序展示。清空一项即删除；访客点开后仍需自己发送。</p>${[0,1,2].map(i => `<section class="topic-editor-row"><input type="hidden" name="topicId${i}" value="${this.h(p.topics?.[i]?.id || '')}">${this.field(`topicText${i}`, `话题 ${i + 1}`, p.topics?.[i]?.text, 'maxlength="100"')}<div>${i>0?this.btn('move-topic','↑ 上移',`data-index="${i}" data-target="${i-1}"`,'text-btn'):''}${i<2?this.btn('move-topic','↓ 下移',`data-index="${i}" data-target="${i+1}"`,'text-btn'):''}</div></section>`).join('')}<p class="small-note">使用上移和下移调整顺序。可见范围在“编辑个人资料”中设置。</p><button type="submit" class="primary full">保存开场话题</button></form>`, { profile: p });
  }
  async upload(blob, purpose, token) {
    if(token!==this.token())throw new Error('当前账号已经切换，请重新选择图片。');
    const r = await fetch(`/api/social/media?purpose=${encodeURIComponent(purpose)}`, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': blob.type }, body: blob });
    const data = await r.json(); if (!r.ok) throw new Error(data.error?.message || '图片上传失败。'); return data.data;
  }
  async selectImage(input) {
    if(this.modal?.saving){input.value='';return;}
    const file = input.files?.[0]; if (!file) return;
    const token=this.token(),modal=this.modal,selection=this.imageSelection=(this.imageSelection||0)+1;
    const current=()=>token===this.token()&&modal===this.modal&&selection===this.imageSelection;
    input.value = '';
    if (!['image/jpeg','image/png','image/webp'].includes(file.type) || file.size > 8 * 1024 * 1024) throw new Error('请选择 8 MB 以内的 PNG、JPEG 或 WebP 图片。');
    const field = input.closest('[data-media-field]'); const values = field?.querySelector('input[type=hidden]').value.split(',').filter(Boolean)||[];
    if (field&&values.length >= Number(field.dataset.maximum)) { if (Number(field.dataset.maximum) !== 1) throw new Error('已达到图片数量上限，请先移除一张。'); }
    const img = new Image(); const url = URL.createObjectURL(file);
    try{await new Promise((resolve,reject) => { img.onload = resolve; img.onerror = () => reject(new Error('图片无法解码，请选择其他图片。')); img.src = url; });}catch(err){URL.revokeObjectURL(url);throw err;}
    if(!current()){URL.revokeObjectURL(url);return;}
    if (img.naturalWidth * img.naturalHeight > 16000000) { URL.revokeObjectURL(url); throw new Error('图片尺寸过大，请选择 1600 万像素以内图片。'); }
    if(input.dataset.purpose==='cover')this.resetCoverColor();
    this.closeCrop();this.crop = { img, url, token, modal, field: input.dataset.field, purpose: input.dataset.purpose, aspect: input.dataset.purpose === 'cover' ? COVER_ASPECT : 1 };
    const overlay=document.createElement('div');overlay.id='crop-root';overlay.innerHTML=`<section class="profile-crop-screen" role="dialog" aria-modal="true" aria-label="裁剪图片"><header><h2>调整${input.dataset.purpose==='cover'?'背景图':'头像'}</h2>${this.btn('reset-crop','重置','','crop-reset')}</header><canvas id="crop-canvas" tabindex="0" aria-label="拖动图片，双指或滚轮缩放；拖动白点调整取景框。键盘方向键移动，加减键缩放。"></canvas><p class="crop-gesture-hint">拖动图片 · 双指缩放 · 白点调整取景框</p><p class="inline-error" id="crop-error" role="alert"></p><footer>${this.btn('close-crop','取消','','crop-cancel')}${this.btn('save-crop','确定','','crop-confirm')}</footer></section>`;
    document.querySelector('.device').append(overlay);this.crop.controller=new ImageCropper(overlay.querySelector('canvas'),img,{aspect:this.crop.aspect,circle:input.dataset.purpose==='avatar'});this.motion.overlay(overlay);
    overlay.querySelector('button')?.focus({ preventScroll: true });
  }
  closeCrop() {
    const wasOpen = Boolean(this.crop);
    if (this.crop) {this.crop.controller?.destroy();URL.revokeObjectURL(this.crop.url);}
    this.crop = null;
    this.motion.cancelTree(document.getElementById('crop-root'));
    document.getElementById('crop-root')?.remove();
    if (wasOpen) document.querySelector('#social-modal-root button')?.focus({ preventScroll: true });
  }
  async saveCrop(b) {
    const crop = this.crop; if (!crop) return;
    const current=()=>this.crop===crop&&crop.token===this.token()&&crop.modal===this.modal;
    b.disabled = true;crop.controller.locked=true;
    try {
      const blob = await new Promise(resolve => crop.controller.export().toBlob(resolve, 'image/jpeg', .9));
      if(!current())return;
      if(!blob)throw new Error('图片处理失败，请重新选择。');
      const media = await this.upload(blob, crop.purpose, crop.token);
      if (!current()) return;
      if(crop.modal.photoScreen&&crop.modal.photoOwn){
        const profile=await this.api('/social/profile',{method:'POST',body:{[crop.field]:media.id}});if(!current())return;
        this.profile=profile;this.ownProfile=profile;this.state.me=profile.user;this.dirty=true;this.closeCrop();this.openProfilePhoto(profile,crop.modal.photoKind);return;
      }
      const field = document.querySelector(`[data-media-field="${crop.field}"]`); if (!field) return;
      const hidden = field.querySelector('input[type=hidden]'); const ids = Number(field.dataset.maximum) === 1 ? [] : hidden.value.split(',').filter(Boolean); ids.push(media.id); hidden.value = ids.join(',');
      field.querySelector('.media-previews').innerHTML = ids.map(id => `<div data-media-preview="${this.h(id)}">${this.image(id)}${this.btn('remove-media','×',`data-id="${this.h(id)}" data-field="${crop.field}"`,'remove-media')}</div>`).join('');
      if(this.modal)this.modal.mutationId=this.uuid();this.stashDraft(field.closest('form')); this.hydrate(field); this.closeCrop();
    } catch (err) { const n = document.getElementById('crop-error'); if (n) n.textContent = err.message; }
    finally { if (b.isConnected) b.disabled = false;if(current())crop.controller.locked=false; }
  }
  ids(value) { return String(value || '').split(',').filter(Boolean); }
  async chat(userId, reference = null, text = '') {
    const token = this.token(),navigation=this.navigationKey(); const c = await this.api('/conversations/friend',{method:'POST',body:{userId}});
    if (token !== this.token()||navigation!==this.navigationKey()) return; this.closeEditor();
    if (await this.openConversation(c.id)) { if (reference) this.setReference(c.id,reference,text); this.renderApp(); }
  }
  async submit(form){
    if(!form.reportValidity())return;if(form.dataset.socialForm==='profile-field'){await this.profileEditing.saveField(form);return;}
    const submit=form.querySelector('button[type=submit]');if(!submit||submit.disabled)return;
    const token=this.token(),nav=this.navigationKey(),modal=this.modal,values=Object.fromEntries(new FormData(form)),kind=form.dataset.socialForm;
    submit.disabled=true;try{
      let patch=null;
      if(kind==='status')patch={status:{text:values.text.trim(),availability:values.availability,expiresAt:values.expiresAt?new Date(values.expiresAt).toISOString():null}};
      if(kind==='topics')patch={topics:[0,1,2].filter(i=>values['topicText'+i]?.trim()).map(i=>({id:values['topicId'+i],text:values['topicText'+i].trim()}))};
      if(patch){const profile=await this.api('/social/profile',{method:'POST',body:patch});if(token!==this.token())return;this.ownProfile=profile;this.state.me=profile.user;if(this.pageId===profile.user.id)this.profile=profile;}
      if(token!==this.token()||nav!==this.navigationKey()||modal!==this.modal)return;
      this.closeEditor();this.redraw();this.toast('已保存。');this.refreshBootstrap({quiet:true});
    }catch(error){if(token===this.token()&&nav===this.navigationKey()&&modal===this.modal)this.showError(error);}
    finally{if(submit.isConnected)submit.disabled=false;}
  }
  async action(button){
    const action=button.dataset.socialAction,id=button.dataset.id,token=this.token(),nav=this.navigationKey(),modal=this.modal;
    const current=()=>token===this.token()&&nav===this.navigationKey();
    if(action==='calendar-day'){toggleCalendarDetail(button);return;}
    if(action==='calendar-range'){
      const section=button.closest('.chat-calendar'),host=section.parentElement;
      this.calendarRange=button.dataset.range==='year'?'year':'quarter';
      const profile=section.closest('#social-modal-root')?this.modal?.draft:this.profile;
      if(profile){
        section.outerHTML=calendarHTML(profile.chatCalendar,this.calendarRange);
        const scroll=host.querySelector('.calendar-scroll');
        if(scroll&&this.calendarRange==='year')scroll.scrollLeft=scroll.scrollWidth;
        host.querySelector('.calendar-ranges button[aria-pressed="true"]')?.focus({preventScroll:true});
      }
      return;
    }
    if(action==='back'){this.back();return;}if(action==='profile'){await this.show('profile',id||this.state.me.id);return;}
    if(action==='close-editor'){this.closeEditor();return;}
    if(action==='profile-photo'){this.openProfilePhoto(this.profile,button.dataset.kind);return;}
    if(action==='cover-color'){this.selectCoverColor(button);return;}if(action==='use-cover-color'){await this.useCoverColor(button);return;}
    if(action.startsWith('profile-')){this.profileEditing.action(action,button);return;}
    if(action==='refresh'){await this.refresh();return;}
    if(['edit-profile','set-status','topics'].includes(action)){
      const request=++this.editorRequest,profile=this.ownProfile||await this.api('/social/profiles/'+this.state.me.id);
      if(!current()||request!==this.editorRequest||modal!==this.modal)return;
      ({'edit-profile':()=>this.profileEditor(profile),'set-status':()=>this.statusEditor(profile),topics:()=>this.topicsEditor(profile)})[action]();return;
    }
    if(action==='move-topic'){const from=button.dataset.index,to=button.dataset.target,form=button.closest('form');for(const key of ['topicId','topicText']){const a=form.querySelector('[name="'+key+from+'"]'),b=form.querySelector('[name="'+key+to+'"]'),value=a.value;a.value=b.value;b.value=value;}return;}
    if(action==='clear-status'){const profile=await this.api('/social/profile',{method:'POST',body:{status:{text:'',availability:'available',expiresAt:null}}});if(!current()||this.modal!==modal)return;this.profile=profile;this.ownProfile=profile;this.closeEditor();this.redraw();return;}
    if(action==='topic-chat'){const topic=this.profile?.topics?.find(topic=>topic.id===id);if(button.dataset.userId===this.state.me.id){this.topicsEditor(this.profile);return;}if(topic)await this.chat(button.dataset.userId,{type:'topic',id},'想问你：'+topic.text);return;}
    if(action==='close-crop'){this.closeCrop();return;}if(action==='save-crop'){await this.saveCrop(button);return;}if(action==='reset-crop'){this.crop?.controller.reset();return;}
    if(action==='remove-media'){const field=button.closest('[data-media-field]'),input=field.querySelector('input[type=hidden]');input.value=input.value.split(',').filter(value=>value!==id).join(',');button.closest('[data-media-preview]').remove();if(button.dataset.field==='coverMediaId')this.resetCoverColor();}
  }
}
