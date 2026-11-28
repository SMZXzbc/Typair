import { Paper } from '../model/PaperTheme';
import { image } from '@kit.ImageKit';
import { ChatStore, chat } from '../model/ChatStore';
import { User, Conversation, Message } from '../model/Models';
import { SocialStore, social } from '../model/SocialStore';
import { SocialProfile, Topic, ProfileMutation, ProfilePatch, ProfileDisplay, Visibility, visibilityFields, VisibilityField } from '../model/SocialModels';
import { MediaDraft, pickImage, cropImage, packImage, solidCover } from '../network/MediaTools';
import { COVER_ASPECT, COVER_COLORS, CoverColor, coverHeight, coverHeroMinHeight } from '../model/ProfileBackgrounds';
import { ImageLease } from '../model/ImageCache';
import { ChatCalendarPanel } from './ChatCalendar';
import { EMPTY_CALENDAR } from '../model/CalendarData';
import { ZoomImage } from './ZoomImage';
import { ProfileImageCrop } from './ProfileImageCrop';
const PURPLE: string = Paper.purple; const INK: string = Paper.ink; const MUTED: string = Paper.muted;
const SCOPE_OPTIONS: SelectOption[] = [{ value: '登录用户' }, { value: '好友' }, { value: '仅自己' }];
@Component
export struct SecureImage {
  @Prop @Watch('load') mediaId: string = '';
  @Prop @Watch('load') epoch: number = 0;
  @Prop widthValue: number = 48;
  @Prop heightValue: number = 48;
  @Prop radius: number = 16;
  @Prop fallback: string = '◌';
  @State bitmap: image.PixelMap | null = null;
  private sequence: number = 0;
  private lease: ImageLease | null = null;
  aboutToAppear(): void { this.load(); }
  aboutToDisappear(): void { ++this.sequence; this.bitmap = null; this.lease?.release(); this.lease = null; }
  private load(): void {
    const sequence = ++this.sequence; this.bitmap = null; this.lease?.release(); this.lease = null;
    if (!this.mediaId) { return; }
    social.acquireMedia(this.mediaId, Math.ceil(this.getUIContext().vp2px(Math.max(this.widthValue, this.heightValue)))).then((lease: ImageLease) => { if (sequence === this.sequence) { this.lease = lease; this.bitmap = lease.pixel; } else { lease.release(); } }).catch(() => {});
  }
  build() {
    Stack() {
      if (this.bitmap) { Image(this.bitmap).width('100%').height('100%').objectFit(ImageFit.Cover).borderRadius(this.radius)
        .transition(TransitionEffect.OPACITY.animation({ duration: chat.motionAllowed() ? 120 : 0 })) }
      else { Text(this.fallback || '◌').fontSize(Math.min(38, this.widthValue * 0.42)).fontColor(PURPLE).width('100%').height('100%').textAlign(TextAlign.Center) }
    }.width(this.widthValue).height(this.heightValue).backgroundColor(Paper.tint).borderRadius(this.radius).clip(true)
  }
}
@Component
export struct ProfilePanel {
  @ObjectLink hub: SocialStore;
  @ObjectLink vm: ChatStore;
  onClose: () => void = () => {};
  @State draft: ProfileMutation = new ProfileMutation();
  @State topicTexts: Topic[] = [];
  @State interests: string = '';
  @State ageText: string = '';
  @State statusMinutes: string = '60';
  @State crop: MediaDraft | null = null;
  @State cropTarget: string = '';
  @State photoProfile: SocialProfile | null = null;
  @State photoKind: string = 'avatar';
  @State photoEditable: boolean = false;
  @State coverColor: string = '';
  private coverSequence: number = 0;
  @State profileHeroHeight: number = 400;
  @State profileWidth: number = 360;
  @State profileField: string = '';
  @State profileValue: string = '';
  @State profileShown: boolean = false;
  @State profileScope: number = 1;
  private cropSequence: number = 0;
  private editorSequence: number = 0;
  private cropDirect: boolean = false;
  private profileDraftBefore: ProfileMutation | null = null;
  private profileTopicsBefore: Topic[] = [];
  private profileInterestsBefore: string = '';
  private profileMinutesBefore: string = '';
  private profileScroller: Scroller = new Scroller();
  private paths: NavPathStack = new NavPathStack();
  private syncRoute(route: string): void {
    if (route === 'profile' || route === 'search') { this.paths.clear(this.vm.motionAllowed()); return; }
    const target = route === 'edit-profile' && this.profileField ? 'field' : route, names = this.paths.getAllPathName();
    if (names[names.length - 1] === target) { return; }
    if (names.includes(target)) { this.paths.popToName(target, this.vm.motionAllowed()); }
    else { this.paths.pushPath({ name: target, param: this.profileField }, this.vm.motionAllowed()); }
  }
  private backHandler: () => boolean = () => { this.goBack(); return true; };
  aboutToAppear(): void { this.hub.initialize(); this.hub.onBack = this.backHandler; this.hub.onRouteChange = (route: string) => { this.syncRoute(route); }; this.syncRoute(this.hub.route); }
  aboutToDisappear(): void { if (this.hub.onBack === this.backHandler) { this.hub.onBack = () => false; } this.hub.onRouteChange = () => {}; ++this.coverSequence; ++this.cropSequence; this.releaseCrop(); }
  private releaseCrop(): void { this.crop = null; }
  private run(operation: () => Promise<void>): void { this.hub.action(operation); }
  private goBack(): void {
    ++this.coverSequence; this.coverColor = '';
    if (this.hub.route === 'crop') { this.cancelCrop(); return; }
    if (this.hub.route === 'edit-profile' && this.profileField) {
      ++this.editorSequence;
      if (this.profileDraftBefore) { this.draft = this.profileDraftBefore; this.topicTexts = this.profileTopicsBefore; this.interests = this.profileInterestsBefore; this.statusMinutes = this.profileMinutesBefore; }
      this.profileField = ''; this.hub.error = ''; this.syncRoute('edit-profile'); return;
    }
    if (!this.hub.back()) { this.onClose(); }
  }
  private cancelCrop(): void { ++this.cropSequence; this.releaseCrop(); this.hub.back(); }
  private async useCrop(zoom: number,x: number,y: number): Promise<void> {
    if (!this.crop) { return; }
    const owner = this.vm.user?.id, draft = this.crop, profileDraft = this.draft, sequence=this.cropSequence;
    const pixel=await cropImage(draft,zoom,x,y,draft.purpose==='avatar');let bytes: ArrayBuffer;
    try { bytes = await packImage(pixel); } finally { pixel.release(); }
    if (sequence!==this.cropSequence || owner !== this.vm.user?.id || draft !== this.crop || this.hub.route !== 'crop' || profileDraft !== this.draft) { return; }
    const saved = await this.hub.upload(bytes, draft.purpose);
    if (sequence!==this.cropSequence || owner !== this.vm.user?.id || draft !== this.crop || this.hub.route !== 'crop' || profileDraft !== this.draft) { return; }
    if(this.cropDirect){
      const patch: ProfilePatch={};if(this.cropTarget==='avatar'){patch.avatarMediaId=saved.id;}else{patch.coverMediaId=saved.id;}
      await this.hub.saveProfile(patch,true);
      if(sequence!==this.cropSequence||owner!==this.vm.user?.id||draft!==this.crop||this.hub.route!=='crop'){return;}
      this.photoProfile=this.hub.ownProfile;this.cancelCrop();return;
    }
    if (this.cropTarget === 'avatar') { this.draft.avatarMediaId = saved.id; } else { this.draft.coverMediaId = saved.id; }
    this.cancelCrop();
  }
  @Builder
  header() {
    Row() {
      Button('‹').width(44).height(44).fontSize(27).backgroundColor(Color.Transparent).fontColor(PURPLE).accessibilityText('返回').onClick(() => { this.goBack(); })
      Text(this.pageTitle()).fontSize(19).fontColor(INK).layoutWeight(1)
    }.width('100%').padding({ left: 8, right: 20, top: 8, bottom: 8 })
    if (this.hub.error) { Text(this.hub.error).fontSize(13).fontColor('#A84560').width('92%').padding(12) }
  }
  private pageTitle(): string {
    switch(this.hub.route) {
      case 'search': return '搜索结果';
      case 'crop': return '裁剪图片';
      default: return '个人主页';
    }
  }
  private time(value: string): string { const date = new Date(value); return (date.getMonth() + 1) + '/' + date.getDate(); }
  private motionMs(duration: number): number { return this.vm.motionAllowed() ? duration : 0; }
  private editProfile(profile: SocialProfile): void {
    const value = new ProfileMutation(); value.nickname = profile.user.nickname; value.avatar = profile.user.avatar;
    value.animations = this.vm.user?.id === profile.user.id ? this.vm.user!.animations : profile.user.animations; value.avatarMediaId = profile.avatarMediaId; value.coverMediaId = profile.coverMediaId;
    value.gender = profile.gender; value.age = profile.age; value.bio = profile.bio; value.interests = profile.interests.slice();
    value.birthday = profile.birthday || ''; value.school = profile.school || ''; value.region = profile.region || ''; value.occupation = profile.occupation || '';
    if (profile.display) { value.display = JSON.parse(JSON.stringify(profile.display)) as ProfileDisplay; }
    value.chatPreferences = profile.chatPreferences; value.status = { text: profile.status.text, availability: profile.status.availability, expiresAt: profile.status.expiresAt };
    value.visibility = JSON.parse(JSON.stringify(profile.visibility)) as Visibility;
    this.draft = value; this.interests = profile.interests.join('，'); this.ageText = profile.age === null ? '' : profile.age.toString();
    this.topicTexts = profile.topics.map((topic: Topic): Topic => ({ id: topic.id, text: topic.text }));
    this.statusMinutes = profile.status.expiresAt ? Math.max(1, Math.round((new Date(profile.status.expiresAt).getTime() - Date.now()) / 60000)).toString() : '60';
    this.profileField = ''; this.hub.push('edit-profile'); this.syncRoute('edit-profile');
  }
  private visibilityValue(key: string): string {
    const v = this.draft.visibility;
    switch (key) { case 'gender': return v.gender; case 'age': return v.age; case 'school': return v.school || 'friends'; case 'region': return v.region || 'friends'; case 'occupation': return v.occupation || 'friends'; case 'bio': return v.bio; case 'interests': return v.interests; case 'chatPreferences': return v.chatPreferences; case 'status': return v.status; case 'topics': return v.topics; case 'cover': return v.cover; default: return v.online; }
  }
  private setVisibility(key: string, index: number): void {
    const value = ['public', 'friends', 'self'][index]; const v = JSON.parse(JSON.stringify(this.draft.visibility)) as Visibility;
    switch (key) { case 'gender': v.gender = value; break; case 'age': v.age = value; break; case 'school': v.school = value; break; case 'region': v.region = value; break; case 'occupation': v.occupation = value; break; case 'bio': v.bio = value; break; case 'interests': v.interests = value; break; case 'chatPreferences': v.chatPreferences = value; break; case 'status': v.status = value; break; case 'topics': v.topics = value; break; case 'cover': v.cover = value; break; default: v.online = value; }
    this.draft.visibility = v;
  }
  private fieldLabel(key: string): string {
    switch (key) { case 'nickname': return '名字'; case 'gender': return '性别'; case 'birthday': return '生日'; case 'school': return '学校'; case 'region': return '地区'; case 'occupation': return '职业'; case 'bio': return '个性签名'; case 'interests': return '爱好'; case 'chatPreferences': return '聊天偏好'; case 'avatar': return '头像'; case 'cover': return '背景图'; case 'status': return '此刻状态'; case 'topics': return '开场话题'; case 'preview': return '主页预览'; default: return '更多设置'; }
  }
  private fieldValue(key: string): string {
    switch (key) { case 'nickname': return this.draft.nickname; case 'gender': return this.draft.gender; case 'birthday': return this.draft.birthday; case 'school': return this.draft.school; case 'region': return this.draft.region; case 'occupation': return this.draft.occupation; case 'bio': return this.draft.bio; case 'interests': return this.interests; case 'chatPreferences': return this.draft.chatPreferences; default: return ''; }
  }
  private tagKey(): string { return this.profileField === 'birthday' ? 'age' : this.profileField; }
  private hasTag(): boolean { return ['gender', 'birthday', 'school', 'region', 'occupation', 'interests'].includes(this.profileField); }
  private tagShown(key: string, display: ProfileDisplay = this.draft.display): boolean {
    if (!display) { return ['gender', 'age', 'interests'].includes(key); }
    switch (key) { case 'gender': return display.gender; case 'age': return display.age; case 'school': return display.school; case 'region': return display.region; case 'occupation': return display.occupation; default: return display.interests; }
  }
  private openProfileField(key: string): void {
    ++this.coverSequence; this.coverColor = '';
    ++this.editorSequence; this.profileField = key; this.profileValue = this.fieldValue(key); this.hub.error = '';
    this.profileDraftBefore = JSON.parse(JSON.stringify(this.draft)) as ProfileMutation;
    this.profileTopicsBefore = this.topicTexts.map((topic: Topic): Topic => ({ id: topic.id, text: topic.text })); this.profileInterestsBefore = this.interests; this.profileMinutesBefore = this.statusMinutes;
    this.profileShown = this.tagShown(this.tagKey()) && (key !== 'birthday' || !!this.draft.birthday || this.draft.age !== null);
    this.profileScope = Math.max(0, ['public', 'friends', 'self'].indexOf(this.visibilityValue(this.tagKey())));
    this.syncRoute('edit-profile');
  }
  private calendarAge(value: string): number | null {
    if (!value) { return null; }
    const today = new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);
    return Number(today.slice(0, 4)) - Number(value.slice(0, 4)) - (today.slice(5) < value.slice(5) ? 1 : 0);
  }
  private async saveProfileField(): Promise<void> {
    const key = this.profileField; const sequence = this.editorSequence; const value = this.profileValue.trim();
    if (key === 'nickname' && !value) { this.hub.error = '名字不能为空'; return; }
    if (key === 'birthday' && value) {
      const date = new Date(value + 'T00:00:00Z'); const age = this.calendarAge(value);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value || value > new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10) || age === null || age > 130) { this.hub.error = '请填写有效生日，格式为 YYYY-MM-DD'; return; }
    }
    const interests = value.split(/[，,]/).map((item: string) => item.trim()).filter((item: string) => !!item);
    if (key === 'interests' && (interests.length > 12 || interests.some((item: string) => item.length > 20))) { this.hub.error = '最多12个爱好，每个不超过20字'; return; }
    switch (key) { case 'nickname': this.draft.nickname = value; break; case 'gender': this.draft.gender = value; break; case 'birthday': this.draft.birthday = value; this.draft.age = this.calendarAge(value); this.ageText = this.draft.age === null ? '' : this.draft.age.toString(); break; case 'school': this.draft.school = value; break; case 'region': this.draft.region = value; break; case 'occupation': this.draft.occupation = value; break; case 'bio': this.draft.bio = value; break; case 'interests': this.interests = value; this.draft.interests = interests; break; case 'chatPreferences': this.draft.chatPreferences = value; break; }
    if (this.hasTag()) {
      const display = JSON.parse(JSON.stringify(this.draft.display)) as ProfileDisplay;
      switch (this.tagKey()) { case 'gender': display.gender = this.profileShown; break; case 'age': display.age = this.profileShown; break; case 'school': display.school = this.profileShown; break; case 'region': display.region = this.profileShown; break; case 'occupation': display.occupation = this.profileShown; break; default: display.interests = this.profileShown; }
      this.draft.display = display; this.setVisibility(this.tagKey(), this.profileScope);
    }
    const draft = this.draft;
    const patch: ProfilePatch = {};
    switch (key) {
      case 'nickname': patch.nickname = this.draft.nickname; break;
      case 'gender': patch.gender = this.draft.gender; break;
      case 'birthday': patch.birthday = this.draft.birthday; break;
      case 'school': patch.school = this.draft.school; break;
      case 'region': patch.region = this.draft.region; break;
      case 'occupation': patch.occupation = this.draft.occupation; break;
      case 'bio': patch.bio = this.draft.bio; break;
      case 'interests': patch.interests = this.draft.interests; break;
      case 'chatPreferences': patch.chatPreferences = this.draft.chatPreferences; break;
      case 'avatar': patch.avatar = this.draft.avatar; patch.avatarMediaId = this.draft.avatarMediaId; break;
      case 'cover': patch.coverMediaId = this.draft.coverMediaId; break;
      case 'status': patch.status = this.draft.status; break;
      case 'topics': patch.topics = this.topicTexts.filter((topic: Topic) => !!topic.text.trim()); break;
    }
    switch (this.tagKey()) {
      case 'gender': patch.display = { gender: this.draft.display.gender }; patch.visibility = { gender: this.draft.visibility.gender }; break;
      case 'age': patch.display = { age: this.draft.display.age }; patch.visibility = { age: this.draft.visibility.age }; break;
      case 'school': patch.display = { school: this.draft.display.school }; patch.visibility = { school: this.draft.visibility.school }; break;
      case 'region': patch.display = { region: this.draft.display.region }; patch.visibility = { region: this.draft.visibility.region }; break;
      case 'occupation': patch.display = { occupation: this.draft.display.occupation }; patch.visibility = { occupation: this.draft.visibility.occupation }; break;
      case 'interests': patch.display = { interests: this.draft.display.interests }; patch.visibility = { interests: this.draft.visibility.interests }; break;
      case 'bio': patch.visibility = { bio: this.draft.visibility.bio }; break;
      case 'chatPreferences': patch.visibility = { chatPreferences: this.draft.visibility.chatPreferences }; break;
      case 'status': patch.visibility = { status: this.draft.visibility.status }; break;
      case 'topics': patch.visibility = { topics: this.draft.visibility.topics }; break;
      case 'cover': patch.visibility = { cover: this.draft.visibility.cover }; break;
      case 'privacy': patch.visibility = { gender: this.draft.visibility.gender, age: this.draft.visibility.age, school: this.draft.visibility.school, region: this.draft.visibility.region, occupation: this.draft.visibility.occupation, bio: this.draft.visibility.bio, interests: this.draft.visibility.interests, chatPreferences: this.draft.visibility.chatPreferences, status: this.draft.visibility.status, topics: this.draft.visibility.topics, cover: this.draft.visibility.cover, online: this.draft.visibility.online }; break;
    }
    await this.hub.saveProfile(patch, true);
    if (sequence === this.editorSequence && this.profileField === key && this.hub.route === 'edit-profile' && this.draft === draft && this.hub.ownProfile) { this.editProfile(this.hub.ownProfile); this.hub.error = ''; }
  }
  private async saveAllProfile(stayEditing: boolean = false): Promise<void> {
    this.draft.interests = this.interests.split(/[，,]/).map((value: string) => value.trim()).filter((value: string) => !!value);
    this.draft.topics = this.topicTexts.filter((topic: Topic) => !!topic.text.trim());
    await this.hub.saveProfile(this.draft, stayEditing);
  }
  private previewProfile(): SocialProfile {
    const user = this.vm.user!;
    return { user: { id: user.id, username: user.username, nickname: this.draft.nickname, avatar: this.draft.avatar, animations: this.draft.animations, avatarMediaId: this.draft.avatarMediaId }, avatarMediaId: this.draft.avatarMediaId, coverMediaId: this.draft.coverMediaId, gender: this.draft.gender, birthday: this.draft.birthday, age: this.draft.age, school: this.draft.school, region: this.draft.region, occupation: this.draft.occupation, display: this.draft.display, bio: this.draft.bio, interests: this.draft.interests, chatPreferences: this.draft.chatPreferences, status: this.draft.status, visibility: this.draft.visibility, topics: this.topicTexts, online: this.vm.connected, isFriend: false, chatCalendar: this.hub.ownProfile?.chatCalendar };
  }
  private moveTopic(index: number, delta: number): void {
    const list = this.topicTexts.slice(); const other = index + delta;
    if (other < 0 || other >= list.length) { return; } const value = list[index]; list[index] = list[other]; list[other] = value; this.topicTexts = list;
  }
  private updateTopic(index: number, text: string): void { this.topicTexts = this.topicTexts.map((topic: Topic, i: number): Topic => ({ id: topic.id, text: i === index ? text : topic.text })); }
  private async chooseMedia(purpose: string, target: string, direct: boolean = false): Promise<void> {
    const owner = this.vm.user?.id; const route = this.hub.route; const profileDraft = this.draft;
    const draft = await pickImage(purpose); if (!draft) { return; }
    if (owner !== this.vm.user?.id || route !== this.hub.route || profileDraft !== this.draft) { return; }
    ++this.coverSequence;this.coverColor='';++this.cropSequence;this.crop = draft; this.cropTarget = target; this.cropDirect=direct;
    this.hub.push('crop');
  }
  private openProfilePhoto(profile: SocialProfile,kind: string,previewing: boolean = false): void {
    if(previewing){return;}++this.coverSequence;this.coverColor='';this.photoProfile=profile;this.photoKind=kind;this.photoEditable=profile.user.id===this.vm.user?.id;this.hub.push('profile-photo');
  }
  private async useCoverColor(direct: boolean): Promise<void> {
    const color=this.coverColor,owner=this.vm.user?.id,route=this.hub.route,draft=this.draft,sequence=++this.coverSequence;
    if(!color||!owner||direct&&(!this.photoEditable||this.photoProfile?.user.id!==owner)){return;}
    const current=(): boolean => sequence===this.coverSequence&&owner===this.vm.user?.id&&route===this.hub.route&&draft===this.draft;
    const bytes=await solidCover(color);if(!current()){return;}
    const saved=await this.hub.upload(bytes,'cover');if(!current()){return;}
    if(direct){await this.hub.saveProfile({coverMediaId:saved.id},true);if(current()){this.photoProfile=this.hub.ownProfile;this.coverColor='';}}
    else{this.draft.coverMediaId=saved.id;this.coverColor='';}
  }
  @Builder
  coverPalette(direct: boolean = false) {
    Column({space:10}) {
      Text('也可以选一个纯色').fontSize(13).fontColor(direct?'#BEB8C5':MUTED).width('100%')
      Flex({wrap:FlexWrap.Wrap}) {
        ForEach(COVER_COLORS,(color: CoverColor)=>{
          Button({type:ButtonType.Normal}) {
            Column({space:5}) { Circle().width(32).height(32).fill(color.value).stroke('#44FFFFFF').strokeWidth(1);Text(color.name).fontSize(11).fontColor(direct?'#EEE9F1':INK) }
          }.width('25%').height(65).padding(4).backgroundColor(this.coverColor===color.value?'#228A70BD':Color.Transparent).borderRadius(12)
            .border({width:this.coverColor===color.value?1:0,color:'#B29ACF'}).enabled(!this.hub.busy)
            .accessibilityText(color.name+'背景'+(this.coverColor===color.value?'，已选择':''))
            .onClick(()=>{++this.coverSequence;this.coverColor=color.value;this.hub.error='';})
        },(color: CoverColor)=>color.value)
      }.width('100%')
      if(this.coverColor){Stack(){Text('纯色预览').fontSize(12).fontColor(Color.White)}.width('100%').height(42).backgroundColor(this.coverColor).borderRadius(10)}
      Button(this.hub.busy?'保存中…':'使用此颜色').width('100%').height(40).fontSize(13).backgroundColor(PURPLE).fontColor(Color.White)
        .enabled(!!this.coverColor&&!this.hub.busy).opacity(this.coverColor?1:0.4).onClick(()=>{this.run(async()=>{await this.useCoverColor(direct);});})
    }.width('100%')
  }
  @Builder
  button(label: string, action: () => void, filled: boolean = false, enabled: boolean = true) {
    Button(label).fontSize(13).height(37).backgroundColor(filled ? PURPLE : '#EEEAFB').fontColor(filled ? Color.White : PURPLE)
      .borderRadius(12).padding({ left: 12, right: 12 }).margin({ right: 5, bottom: 5 }).enabled(!this.hub.busy && enabled).onClick(action)
  }
  @Builder
  hint(text: string) { Text(text).fontSize(12).fontColor(MUTED).lineHeight(20).width('100%') }
  @Builder
  section(text: string) { Text(text).fontSize(17).fontWeight(FontWeight.Medium).fontColor(INK).width('100%').margin({ top: 14, bottom: 4 }) }
  @Builder
  image(mediaId: string, width: number = 98, height: number = 98, ids: string[] = [], index: number = 0) { SecureImage({ mediaId: mediaId, epoch: this.hub.mediaEpoch, widthValue: width, heightValue: height, radius: 14, fallback: '图片' }).constraintSize({ maxWidth: '100%' }).accessibilityText('查看图片大图').onClick(() => { this.hub.openMedia(ids.length ? ids : [mediaId], index); }) }
  @Builder
  face(user: User, faceSize: number = 42) { SecureImage({ mediaId: user.avatarMediaId || '', epoch: this.hub.mediaEpoch, widthValue: faceSize, heightValue: faceSize, radius: faceSize / 2, fallback: user.avatar }) }
  @Builder
  profileRow(icon: Resource, label: string, action: () => void, detail: string = '') {
    Row({ space: 14 }) {
      Image(icon).width(23).height(23)
      Text(label).fontSize(16).fontColor(INK).layoutWeight(1)
      if (detail) { Text(detail).fontSize(12).fontColor(MUTED).constraintSize({ maxWidth: '38%' }).maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis }) }
      Image($r('app.media.typair_ui_chevron')).width(17).height(17).opacity(0.6)
    }.width('100%').constraintSize({ minHeight: 62 }).padding({ left: 22, right: 20, top: 16, bottom: 16 }).backgroundColor(Paper.card)
      .accessibilityText(label).onClick(action)
  }
  @Builder
  profileTopics(profile: SocialProfile) {
    Column({ space: 9 }) {
      ForEach(profile.topics, (topic: Topic) => {
        Text(`${topic.text}  ›`).fontSize(15).fontColor(PURPLE).width('100%').padding(15).backgroundColor('#F3F1FC').borderRadius(14)
          .onClick(() => { if (profile.user.id !== this.vm.user?.id) { this.run(async () => { await this.hub.topicReply(profile.user.id, topic); }); } })
      }, (topic: Topic) => topic.id)
      if (profile.user.id === this.vm.user?.id) { this.button('管理开场话题', () => { this.editProfile(profile); }) }
    }.width('100%').padding({ left: 20, right: 20, bottom: 14 })
  }
  @Builder
  profileTag(text: string) {
    Text(text).fontSize(12).fontColor('#E8E3EE').padding({left:10,right:10,top:4,bottom:4}).backgroundColor('#44201B26').borderRadius(15).margin({ right: 7, bottom: 7 })
  }
  private editProfilePart(profile: SocialProfile, field: string): void { this.editProfile(profile); this.openProfileField(field); }
  private chooseProfileTopic(profile: SocialProfile, topic: Topic, previewing: boolean): void {
    if (previewing) { return; }
    if (profile.user.id === this.vm.user?.id) { this.editProfilePart(profile, 'topics'); }
    else if (profile.isFriend) { this.run(async () => { await this.hub.topicReply(profile.user.id, topic); }); }
  }
  @Builder
  profileHomeContent(profile: SocialProfile, previewing: boolean = false) {
    Column() {
      ChatCalendarPanel({data:profile.chatCalendar || EMPTY_CALENDAR})
      if (!previewing && !profile.isFriend && profile.user.id !== this.vm.user?.id) {
        Row() {
          this.button('申请成为好友', () => { this.vm.action(async () => { await this.vm.requestFriend(profile.user.id); }); })
        }.width('100%').justifyContent(FlexAlign.Center).margin({top:24})
        Button('举报与拉黑').width('100%').height(44).fontSize(13).backgroundColor(Color.Transparent).fontColor(PURPLE).onClick(()=>{this.vm.safety.report(profile.user);})
      }
    }.width('100%').padding({left:22,right:22,top:22,bottom:28}).backgroundColor(Paper.canvas).borderRadius({topLeft:24,topRight:24}).margin({top:-22})
  }
  @Builder
  profileHero(profile: SocialProfile, previewing: boolean = false) {
    Stack({alignContent:Alignment.TopStart}) {
      if(profile.coverMediaId){SecureImage({mediaId:profile.coverMediaId,epoch:this.hub.mediaEpoch,widthValue:this.profileWidth,heightValue:Math.max(coverHeroMinHeight(this.profileWidth),this.profileHeroHeight),radius:0,fallback:' '})}
    Column() {
        Row({ space: 9 }) {
          if (!previewing) {
            Button({ type: ButtonType.Circle }) { Image($r('app.media.auth_back')).width(21).height(21).fillColor(Color.White) }
              .width(44).height(44).backgroundColor('#18FFFFFF').accessibilityText('关闭个人主页').onClick(() => { this.goBack(); })
          }
          Blank()
          if (!previewing && profile.user.id === this.vm.user?.id) {
            Button('编辑主页').height(38).padding({left:14,right:14}).fontSize(13).backgroundColor('#28FFFFFF').fontColor(Color.White).onClick(() => { this.editProfile(profile); })
          }
        }.width('100%').height(previewing ? 12 : 58).padding({left:14,right:14})
        Row().width('100%').height(previewing?22:46)
        Column() {
        Row({ space: 12 }) {
          Stack() {SecureImage({mediaId:profile.avatarMediaId,epoch:this.hub.mediaEpoch,widthValue:80,heightValue:80,radius:40,fallback:profile.user.avatar})}.width(83).height(83).backgroundColor('#BBFFFFFF').borderRadius(42).accessibilityText('查看头像').onClick(()=>{this.openProfilePhoto(profile,'avatar',previewing);})
          Column({ space: 3 }) {
            Text(profile.user.nickname).fontSize(23).fontWeight(FontWeight.Medium).fontColor(Color.White).textShadow({radius:3,color:'#AA201B26',offsetY:1}).maxLines(3).wordBreak(WordBreak.BREAK_ALL)
            Text(`Typair ID：${profile.user.username}`).fontSize(11).fontColor('#F4F0FA').textShadow({radius:3,color:'#AA201B26',offsetY:1}).wordBreak(WordBreak.BREAK_ALL)
            if (profile.user.id === this.vm.user?.id || profile.online !== null) {
              Row({ space: 5 }) {
                if (profile.user.id !== this.vm.user?.id || this.vm.presenceMode() !== 'invisible') {
                  Column().width(6).height(6).borderRadius(3).backgroundColor(profile.user.presence === 'dnd' ? '#B56C78' : profile.online ? '#3E927C' : '#B7AFBF')
                }
                Text(profile.user.id === this.vm.user?.id ? !this.vm.connected ? '连接中' : this.vm.presenceMode() === 'invisible' ? '隐身' : this.vm.presenceMode() === 'dnd' ? '勿扰' : '在线' : profile.user.presence === 'dnd' ? '勿扰' : profile.online ? '在线' : '暂未在线').fontSize(11).fontColor('#F4F0FA').textShadow({radius:3,color:'#AA201B26',offsetY:1})
              }
            }
          }.alignItems(HorizontalAlign.Start).layoutWeight(1)
        }.width('100%').alignItems(VerticalAlign.Center).margin({bottom:21})
        if (profile.bio) {
          Text(profile.bio).fontFamily('TypairHand').fontSize(18).fontColor(Color.White).textShadow({radius:3,color:'#AA201B26',offsetY:1}).lineHeight(30).width('100%').wordBreak(WordBreak.BREAK_ALL).margin({bottom:16})
        }
        else if (profile.user.id === this.vm.user?.id) { Text('用一句话介绍自己').fontSize(13).fontColor('#BFB6CA').width('100%').margin({bottom:12}) }
        Flex({ wrap: FlexWrap.Wrap }) {
          if (profile.gender && this.tagShown('gender', profile.display)) { this.profileTag(profile.gender) }
          if (profile.age !== null && this.tagShown('age', profile.display)) { this.profileTag(profile.age + ' 岁') }
          if (profile.school && this.tagShown('school', profile.display)) { this.profileTag(profile.school) }
          if (profile.region && this.tagShown('region', profile.display)) { this.profileTag(profile.region) }
          if (profile.occupation && this.tagShown('occupation', profile.display)) { this.profileTag(profile.occupation) }
          if (this.tagShown('interests', profile.display)) { ForEach(profile.interests, (interest: string) => { this.profileTag(interest) }, (interest: string) => interest) }
        }.width('100%')
        if (profile.chatPreferences) { Text(`和我聊天时 · ${profile.chatPreferences}`).fontSize(12).lineHeight(21).fontColor('#E2DBEA').width('100%').margin({top:10}) }
        }.width('100%').padding({left:22,right:22,bottom:48}).alignItems(HorizontalAlign.Start)
    }.width('100%').constraintSize({minHeight:coverHeroMinHeight(this.profileWidth)}).onAreaChange((_old: Area,area: Area)=>{const height=Number(area.height);if(height!==this.profileHeroHeight){this.profileHeroHeight=height;}})
    }.id('profile-cover').width('100%').backgroundColor('#40374C').clip(true).accessibilityText('查看背景图').onClick(()=>{this.openProfilePhoto(profile,'cover',previewing);})
  }
  @Builder
  profilePage(profile: SocialProfile) {
    Scroll(this.profileScroller) {
      Column() {
        this.profileHero(profile)
        this.profileHomeContent(profile)
      }.width('100%').backgroundColor(Paper.canvas)
        .onAreaChange((_old: Area, area: Area) => { this.profileWidth = Math.max(1, Number(area.width)); })
    }.width('100%').layoutWeight(1).scrollBar(BarState.Off)
  }
  @Builder
  editRow(key: string, value: string = '') {
    Row({ space: 12 }) {
      Text(this.fieldLabel(key)).fontSize(15).fontColor('#929296').width(78)
      if (key === 'cover' && this.draft.coverMediaId) { SecureImage({ mediaId: this.draft.coverMediaId, epoch: this.hub.mediaEpoch, widthValue: 55, heightValue: 43, radius: 6, fallback: ' ' }); Blank() }
      else { Text(value || this.fieldValue(key) || '未填写').fontSize(15).fontColor(value || this.fieldValue(key) ? INK : '#B9B9BD').layoutWeight(1).maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis }) }
      Image($r('app.media.typair_ui_chevron')).width(15).height(15).opacity(0.45)
    }.width('100%').constraintSize({ minHeight: 58 }).padding({ top: 15, bottom: 15 }).border({ width: { bottom: 0.5 }, color: Paper.line }).onClick(() => { this.openProfileField(key); })
  }
  @Builder
  profileEditor(fieldMode: boolean = false, fieldKey: string = '') {
    Row({ space: 10 }) {
      Button('‹').fontSize(29).width(44).height(44).fontColor(INK).backgroundColor(Color.Transparent).accessibilityText('返回').onClick(() => { this.goBack(); })
      Text(fieldKey ? fieldKey === 'preview' ? '主页预览' : '编辑' + this.fieldLabel(fieldKey) : '编辑资料').fontSize(18).fontWeight(FontWeight.Medium).fontColor(INK).textAlign(TextAlign.Center).layoutWeight(1)
      if (!fieldMode) { Button('预览').height(40).fontSize(14).fontColor(INK).backgroundColor(Color.Transparent).onClick(() => { this.openProfileField('preview'); }) }
      else if (fieldKey !== 'preview') { Button('保存').height(40).fontSize(14).fontColor('#EC6580').backgroundColor(Color.Transparent).enabled(!this.hub.busy).onClick(() => { this.run(async () => { await this.saveProfileField(); }); }) }
      else { Blank().width(40) }
    }.width('100%').padding({ left: 12, right: 12, top: 12, bottom: 12 }).backgroundColor(Paper.canvas)
    if (this.hub.error) { Text(this.hub.error).fontSize(13).fontColor('#B44162').width('100%').padding(12).backgroundColor('#FFF0F3') }
    Scroll() {
      Column({ space: 14 }) {
        if (!fieldMode) {
          Column({ space: 9 }) {
            Stack({ alignContent: Alignment.BottomEnd }) {
              SecureImage({ mediaId: this.draft.avatarMediaId, epoch: this.hub.mediaEpoch, widthValue: 96, heightValue: 96, radius: 48, fallback: this.draft.avatar })
              Text('✎').fontSize(18).fontColor(Color.White).width(28).height(28).textAlign(TextAlign.Center).backgroundColor('#38383E').borderRadius(14)
            }.onClick(() => { this.openProfileField('avatar'); })
            Text('点击更换头像').fontSize(11).fontColor('#9C9CA1')
          }.width('100%').padding({ top: 20, bottom: 14 })
          Column() {
            this.editRow('nickname')
            Row({ space: 12 }) { Text('Typair ID').fontSize(15).fontColor('#929296').width(78); Text(this.vm.user?.username || '').fontSize(15).fontColor(INK).layoutWeight(1) }.width('100%').height(58)
            this.editRow('cover', this.draft.coverMediaId ? '已设置' : '选择喜欢的图片')
          }.width('100%').padding({ left: 17, right: 17 }).backgroundColor(Paper.card).borderRadius(18)
          Column() { this.editRow('bio') }.width('100%').padding({ left: 17, right: 17 }).backgroundColor(Paper.card).borderRadius(18)
          Column() {
            this.editRow('gender')
            this.editRow('birthday', this.draft.birthday || (this.draft.age === null ? '' : this.draft.age + ' 岁 · 还未设置生日'))
            this.editRow('region'); this.editRow('occupation'); this.editRow('school'); this.editRow('interests')
          }.width('100%').padding({ left: 17, right: 17 }).backgroundColor(Paper.card).borderRadius(18)
          Column() { this.editRow('chatPreferences'); this.editRow('advanced', '可见范围与展示') }.width('100%').padding({ left: 17, right: 17 }).backgroundColor(Paper.card).borderRadius(18)
          this.hint('资料可以留空，标签由你决定是否展示。')
          Button('完成').width('100%').height(46).backgroundColor(PURPLE).fontColor(Color.White).borderRadius(14).enabled(!this.hub.busy).onClick(() => { this.goBack(); })
        } else if (fieldKey === 'preview') { this.profileHero(this.previewProfile(), true); this.profileHomeContent(this.previewProfile(), true) }
        else if (fieldKey === 'gender') {
          Column() {
            ForEach(['男', '女', '其他', '不透露', ''], (value: string) => {
              Row() { Text(value || '不填写').fontSize(17).fontColor(INK).layoutWeight(1); if (this.profileValue === value) { Text('✓').fontSize(24).fontColor('#FF365B') } }
                .width('100%').height(58).border({ width: { bottom: 0.5 }, color: Paper.line }).accessibilityText((value || '不填写') + (this.profileValue === value ? '，已选择' : '')).onClick(() => { this.profileValue = value; })
            }, (value: string) => value)
          }.width('100%').padding({ left: 18, right: 18 }).backgroundColor(Paper.card).borderRadius(18)
        } else if (fieldKey === 'avatar' || fieldKey === 'cover') {
          Column({ space: 15 }) {
            if(fieldKey==='cover'&&this.coverColor){Stack(){}.id('profile-cover-preview').width(Math.min(360,this.profileWidth-72)).height(coverHeight(Math.min(360,this.profileWidth-72))).backgroundColor(this.coverColor).borderRadius(12)}
            else{SecureImage({ mediaId: fieldKey === 'avatar' ? this.draft.avatarMediaId : this.draft.coverMediaId, epoch: this.hub.mediaEpoch, widthValue: fieldKey === 'avatar' ? 120 : Math.min(360,this.profileWidth-72), heightValue: fieldKey === 'avatar'?120:coverHeight(Math.min(360,this.profileWidth-72)), radius: fieldKey === 'avatar' ? 60 : 12, fallback: fieldKey==='avatar'?this.draft.avatar:' ' })}
            this.button('选择图片并裁剪', () => { this.run(async () => { await this.chooseMedia(fieldKey, fieldKey); }); }, true)
            this.button('移除图片', () => { if (fieldKey === 'avatar') { this.draft.avatarMediaId = ''; } else { ++this.coverSequence;this.coverColor='';this.draft.coverMediaId = ''; } })
            if (fieldKey === 'cover') { this.coverPalette() }
            if (fieldKey === 'avatar') { TextInput({ text: this.draft.avatar, placeholder: '备用头像文字或表情' }).maxLength(16).onChange((value: string) => { this.draft.avatar = value; }) }
          }.width('100%').padding(18).backgroundColor(Paper.card).borderRadius(18)
        } else if (fieldKey === 'status') { Column({ space: 12 }) { this.profileStatusEditor() }.width('100%').padding(18).backgroundColor(Paper.card).borderRadius(18) }
        else if (fieldKey === 'topics') { Column({ space: 12 }) { this.profileTopicEditor() }.width('100%').padding(18).backgroundColor(Paper.card).borderRadius(18) }
        else if (fieldKey === 'advanced') { this.profileAdvancedEditor() }
        else {
          Column({ space: 12 }) {
            if (fieldKey === 'bio' || fieldKey === 'chatPreferences') {
              TextArea({ text: this.profileValue, placeholder: this.fieldLabel(fieldKey) }).height(150).maxLength(fieldKey === 'bio' ? 200 : 500).backgroundColor(Paper.field).onChange((value: string) => { this.profileValue = value; })
            } else if (fieldKey === 'birthday') {
              TextInput({ text: this.profileValue, placeholder: 'YYYY-MM-DD' }).maxLength(10).onChange((value: string) => { this.profileValue = value; })
              this.button('选择生日', () => { this.getUIContext().showDatePickerDialog({ start: new Date('1896-01-01'), end: new Date(), selected: this.profileValue ? new Date(this.profileValue + 'T12:00:00') : new Date('2000-01-01'), onDateAccept: (date: Date) => { this.profileValue = `${date.getFullYear()}-${(date.getMonth() + 1).toString().padStart(2, '0')}-${date.getDate().toString().padStart(2, '0')}`; } }); })
              this.hint('完整生日仅自己可见。开启年龄标签后，主页只展示自动计算的年龄。')
            } else {
              TextInput({ text: this.profileValue, placeholder: this.fieldLabel(fieldKey) }).maxLength(fieldKey === 'nickname' ? 32 : fieldKey === 'interests' ? 260 : fieldKey === 'occupation' ? 40 : 80).backgroundColor(Paper.field).onChange((value: string) => { this.profileValue = value; })
              if (fieldKey === 'interests') { this.hint('用逗号分隔，最多12个爱好，每个不超过20字。') }
            }
          }.width('100%').padding(18).backgroundColor(Paper.card).borderRadius(18)
        }
        if (this.hasTag()) {
          Text('是否在主页展示').fontSize(13).fontColor('#99999F').width('100%').margin({ top: 10 })
          Column() {
            Row() {
              Text('展示' + (fieldKey === 'birthday' ? '年龄' : this.fieldLabel(fieldKey)) + '标签').fontSize(16).fontColor(INK).layoutWeight(1)
              Toggle({ type: ToggleType.Switch, isOn: this.profileShown }).selectedColor('#FF365B').onChange((value: boolean) => { this.profileShown = value; })
            }.width('100%').height(60)
            Row() {
              Text('谁可以看见').fontSize(14).fontColor(MUTED).layoutWeight(1)
              Select(SCOPE_OPTIONS).selected(this.profileScope).value(SCOPE_OPTIONS[this.profileScope].value as string).onSelect((index: number) => { this.profileScope = index; })
            }.width('100%').height(60)
          }.width('100%').padding({ left: 18, right: 18 }).backgroundColor(Paper.card).borderRadius(18)
        }
      }.width('100%').padding({ left: fieldKey === 'preview' ? 0 : 16, right: fieldKey === 'preview' ? 0 : 16, top: 4, bottom: 30 }).alignItems(HorizontalAlign.Start)
    }.width('100%').layoutWeight(1).scrollBar(BarState.Off).backgroundColor(Paper.canvas)
      .onAreaChange((_old: Area, area: Area) => { this.profileWidth = Math.max(1, Number(area.width)); })
  }
  @Builder
  profileStatusEditor() {
      this.section('此刻状态')
      TextInput({ text: this.draft.status.text, placeholder: '此刻的状态，可清空结束' }).maxLength(100).onChange((value: string) => { this.draft.status = { text: value, availability: this.draft.status.availability, expiresAt: value.trim() ? new Date(Date.now() + Math.max(1, Number(this.statusMinutes) || 60) * 60000).toISOString() : null }; })
      Select([{ value: '想聊聊' }, { value: '慢回' }, { value: '忙碌' }, { value: '请勿打扰' }]).selected(['available', 'slow', 'busy', 'dnd'].indexOf(this.draft.status.availability)).value(['想聊聊', '慢回', '忙碌', '请勿打扰'][Math.max(0, ['available', 'slow', 'busy', 'dnd'].indexOf(this.draft.status.availability))]).onSelect((index: number) => { this.draft.status = { text: this.draft.status.text, availability: ['available', 'slow', 'busy', 'dnd'][index], expiresAt: this.draft.status.expiresAt }; })
      TextInput({ text: this.statusMinutes, placeholder: '状态多少分钟后到期' }).type(InputType.Number).onChange((value: string) => { this.statusMinutes = value; this.draft.status = { text: this.draft.status.text, availability: this.draft.status.availability, expiresAt: this.draft.status.text.trim() ? new Date(Date.now() + Math.max(1, Number(value) || 60) * 60000).toISOString() : null }; })
  }
  @Builder
  profileTopicEditor() {
      this.section('开场话题 · 最多三个')
      ForEach(this.topicTexts, (topic: Topic, index: number) => {
        Column({ space: 7 }) {
          TextInput({ text: topic.text, placeholder: '朋友可以用什么话题找你' }).maxLength(100).onChange((value: string) => { this.updateTopic(index, value); })
          Row() { this.button('上移', () => { this.moveTopic(index, -1); }); this.button('下移', () => { this.moveTopic(index, 1); }); this.button('删除', () => { this.topicTexts = this.topicTexts.filter((_item: Topic, i: number) => i !== index); }) }
        }.width('100%')
      }, (_topic: Topic, index: number) => index.toString())
      if (this.topicTexts.length < 3) { this.button('添加开场话题', () => { this.topicTexts = this.topicTexts.concat([{ id: '', text: '' }]); }) }
  }
  @Builder
  profileAdvancedEditor() {
    Column({ space: 12 }) {
      this.profileStatusEditor()
      this.profileTopicEditor()
      this.section('资料可见范围')
      ForEach(visibilityFields, (field: VisibilityField) => {
        Row() {
          Text(field.label).fontSize(14).fontColor(INK).layoutWeight(1)
          Select(SCOPE_OPTIONS).selected(Math.max(0, ['public', 'friends', 'self'].indexOf(this.visibilityValue(field.key)))).value(SCOPE_OPTIONS[Math.max(0, ['public', 'friends', 'self'].indexOf(this.visibilityValue(field.key)))].value as string).onSelect((index: number) => { this.setVisibility(field.key, index); })
        }.width('100%')
      }, (field: VisibilityField) => field.key)
      Row() { Text('界面动画').fontSize(14).fontColor(INK).layoutWeight(1); Toggle({ type: ToggleType.Switch, isOn: this.draft.animations }).selectedColor(PURPLE).onChange((value: boolean) => { this.draft.animations = value; }) }.width('100%')
    }.width('100%').padding(18).backgroundColor(Paper.card).borderRadius(18)
  }
  @Builder
  cropPage() {
    if(this.crop){ProfileImageCrop({draft:this.crop,busy:this.hub.busy,error:this.hub.error,onCancel:()=>{this.cancelCrop();},onConfirm:(zoom: number,x: number,y: number)=>{this.run(async()=>{await this.useCrop(zoom,x,y);});}})}
  }
  @Builder
  profilePhotoPage() {
    Column() {
      Row(){Button('×').width(44).height(44).fontSize(31).backgroundColor(Color.Transparent).fontColor(Color.White).accessibilityText('关闭大图').onClick(()=>{this.goBack();});Text(this.photoKind==='avatar'?'头像':'背景图').fontSize(16).fontColor('#BBBBBB');Blank()}.width('100%').padding({left:14,right:14,top:10,bottom:8})
      if(this.photoProfile){
        Scroll(){Column({space:20}){
          if(this.photoKind==='cover'&&this.coverColor){Stack(){}.width(Math.min(480,this.profileWidth-36)).height(Math.min(480,this.profileWidth-36)/COVER_ASPECT).backgroundColor(this.coverColor)}
          else{SecureImage({mediaId:this.photoKind==='avatar'?this.photoProfile.avatarMediaId:this.photoProfile.coverMediaId,epoch:this.hub.mediaEpoch,widthValue:Math.min(480,this.profileWidth-36),heightValue:this.photoKind==='avatar'?Math.min(480,this.profileWidth-36):Math.min(480,this.profileWidth-36)/COVER_ASPECT,radius:this.photoKind==='avatar'?Math.min(480,this.profileWidth-36)/2:0,fallback:this.photoKind==='avatar'?this.photoProfile.user.avatar:'还没有背景图'})}
          if(this.photoKind==='cover'&&this.photoEditable&&this.photoProfile.user.id===this.vm.user?.id){Column(){this.coverPalette(true)}.width('100%').padding({left:26,right:26})}
        }.width('100%').padding({top:18,bottom:12})}.width('100%').layoutWeight(1).scrollBar(BarState.Off)
      }
      if(this.hub.error){Text(this.hub.error).fontSize(13).fontColor('#FFB0BE').padding(18)}
      if(this.photoEditable&&this.photoProfile?.user.id===this.vm.user?.id){
        Button(this.photoKind==='avatar'?'更换头像':'更换背景图').width('86%').height(52).fontSize(16).backgroundColor('#252426').fontColor(Color.White).borderRadius(17).enabled(!this.hub.busy).margin({top:24,bottom:32})
          .onClick(()=>{this.run(async()=>{await this.chooseMedia(this.photoKind,this.photoKind,true);});})
      }
    }.width('100%').height('100%').backgroundColor('#080809')
  }
  @Builder
  searchPage() {
    Scroll() {
      Column({ space: 12 }) {
        this.hint(`搜索“${this.hub.searchQuery}”的已保存内容`)
        this.section('联系人')
        ForEach(this.hub.search.users, (user: User) => { Row({ space: 10 }) { this.face(user); Text(user.nickname).fontSize(16).fontColor(INK) }.width('100%').padding(12).onClick(() => { this.run(async () => { await this.hub.openProfile(user.id); }); }) }, (user: User) => user.id)
        this.section('会话')
        ForEach(this.hub.search.conversations, (item: Conversation) => { Text(item.peer?.nickname || item.title).fontSize(16).fontColor(PURPLE).padding(12).width('100%').onClick(() => { this.vm.action(async () => { await this.vm.openConversation(item); }); }) }, (item: Conversation) => item.id)
        this.section('正式消息')
        ForEach(this.hub.search.messages, (item: Message) => { Column({ space: 7 }) { Text(item.text).fontSize(15).lineHeight(24).fontColor(INK).width('100%'); Text(this.time(item.createdAt)).fontSize(11).fontColor(MUTED).width('100%') }.padding(12).width('100%').backgroundColor(Paper.card).borderRadius(13).onClick(() => { this.vm.action(async () => { await this.vm.openMessageHistory(item.conversationId, item.id, this.hub.searchQuery); }); }) }, (item: Message) => item.id)
        this.hint('这里只查找已保存的内容；未发送文字不进入搜索。')
      }.width('100%').padding(20)
    }.width('100%').layoutWeight(1).scrollBar(BarState.Auto)
  }
  @Builder
  mediaViewer() {
    Column({ space: 12 }) {
      Row() { Button('关闭大图').height(44).onClick(() => { this.hub.closeMedia(); }); Blank(); Text((this.hub.viewerIndex + 1) + ' / ' + this.hub.viewerIds.length).fontColor(Color.White) }.width('100%')
      Stack() {
        ZoomImage({ frame: this.hub.viewerFrame, mediaKey: this.hub.viewerIds[this.hub.viewerIndex], onStep: (direction: number) => { this.hub.stepMedia(direction); } })
        if (this.hub.viewerLoading) { LoadingProgress().width(36).height(36).color(Color.White) }
        if (this.hub.viewerError) { Column() { Text(this.hub.viewerError).fontColor(Color.White); Button('重试').onClick(() => { this.hub.openMedia(this.hub.viewerIds, this.hub.viewerIndex); }) } }
      }.width('100%').layoutWeight(1)
      Row({ space: 20 }) { Button('上一张').height(44).enabled(this.hub.viewerIndex > 0).onClick(() => { this.hub.stepMedia(-1); }); Button('下一张').height(44).enabled(this.hub.viewerIndex < this.hub.viewerIds.length - 1).onClick(() => { this.hub.stepMedia(1); }) }
    }.width('100%').height('100%').padding(18).backgroundColor('#F01B172A').zIndex(20)
      .transition(TransitionEffect.OPACITY.animation({ duration: this.motionMs(160) }))
  }
  @Builder
  rootPage() {
    Column() {
      if (this.hub.route === 'search') { this.header(); this.searchPage() }
      else if (this.hub.profile) { this.profilePage(this.hub.profile) }
      else { this.header(); Column({ space: 18 }) {
        if (this.hub.loading) { LoadingProgress().width(32).height(32).color(PURPLE); Text('正在读取资料…').fontColor(MUTED) }
        else { Text(this.hub.error || '资料暂不可用').fontColor(MUTED); Button('重试').onClick(() => { this.hub.refresh(); }) }
      }.width('100%').layoutWeight(1).justifyContent(FlexAlign.Center) }
    }.width('100%').height('100%').backgroundColor(Paper.canvas)
  }
  @Builder
  destination(name: string, param: Object) {
    NavDestination() {
      Column() {
        if (name === 'edit-profile') { this.profileEditor(false) }
        else if (name === 'field') { this.profileEditor(true, param as string) }
        else if (name === 'crop') { this.cropPage() }
        else if (name === 'profile-photo') { this.profilePhotoPage() }
      }.width('100%').height('100%').backgroundColor(Paper.canvas)
    }.hideTitleBar(true).onBackPressed(() => { this.goBack(); return true; })
  }
  build() {
    Stack() {
      Navigation(this.paths) { this.rootPage() }.navDestination(this.destination).hideTitleBar(true).mode(NavigationMode.Stack).width('100%').height('100%')
      if (this.hub.viewerIds.length) { this.mediaViewer() }
    }.width('100%').height('100%')
  }
}

