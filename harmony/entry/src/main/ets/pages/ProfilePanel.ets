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
import { MAX_PROFILE_INTERESTS, MAX_PROFILE_CHAT_PREFERENCES, PROFILE_GENDERS, ProfileEditorFields, profileEditorPatch } from '../model/ProfileEditorFields';
const PURPLE: string = Paper.purple; const INK: string = Paper.ink; const MUTED: string = Paper.muted;
const TAG_FIELDS: string[] = ['gender', 'age', 'school', 'region', 'occupation', 'interests'];
const SCOPE_OPTIONS: SelectOption[] = [{ value: '登录用户' }, { value: '好友' }, { value: '仅自己' }];
@Component
export struct SecureImage {
  @Prop @Watch('load') mediaId: string = '';
  @Prop @Watch('load') epoch: number = 0;
  @Prop widthValue: number = 48;
  @Prop heightValue: number = 48;
  @Prop radius: number = 16;
  @Prop fallback: string = '◌';
  @Prop placeholderColor: ResourceColor = Paper.tint;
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
    }.width(this.widthValue).height(this.heightValue).backgroundColor(this.placeholderColor).borderRadius(this.radius).clip(true)
  }
}
@Component
export struct ProfilePanel {
  @ObjectLink hub: SocialStore;
  @ObjectLink vm: ChatStore;
  onClose: () => void = () => {};
  onSettings: () => void = () => {};
  @State draft: ProfileMutation = new ProfileMutation();
  @State topicTexts: Topic[] = [];
  @State statusMinutes: string = '60';
  @State crop: MediaDraft | null = null;
  @State cropTarget: string = '';
  @State photoProfile: SocialProfile | null = null;
  @State photoKind: string = 'avatar';
  @State photoEditable: boolean = false;
  @State coverColor: string = '';
  private coverSequence: number = 0;
  @State profileHeroHeight: number = 400;
  @State previewHeroHeight: number = 400;
  @State profileWidth: number = 360;
  @State profileField: string = '';
  @State editorFields: ProfileEditorFields = new ProfileEditorFields(new ProfileMutation());
  private cropSequence: number = 0;
  private editorSequence: number = 0;
  private cropDirect: boolean = false;
  private profileDraftBefore: ProfileMutation | null = null;
  private profileTopicsBefore: Topic[] = [];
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
      if (this.profileDraftBefore) { this.draft = this.profileDraftBefore; this.topicTexts = this.profileTopicsBefore; this.statusMinutes = this.profileMinutesBefore; }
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
    this.draft = value;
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
  private editorTitle(group: string): string {
    switch (group) {
      case 'identity': return '名字与签名';
      case 'basics': return '基本资料';
      case 'schoolWork': return '学校与职业';
      case 'interests': return '爱好与聊天偏好';
      case 'privacy': return '展示设置';
      case 'avatar': return '编辑头像';
      case 'cover': return '编辑背景图';
      case 'status': return '此刻状态';
      case 'topics': return '开场话题';
      case 'preview': return '主页预览';
      default: return '编辑资料';
    }
  }
  private tagShown(key: string, display: ProfileDisplay = this.draft.display): boolean {
    if (!display) { return ['gender', 'age', 'interests'].includes(key); }
    switch (key) { case 'gender': return display.gender; case 'age': return display.age; case 'school': return display.school; case 'region': return display.region; case 'occupation': return display.occupation; default: return display.interests; }
  }
  private setTagShown(key: string, shown: boolean): void {
    const display = JSON.parse(JSON.stringify(this.draft.display)) as ProfileDisplay;
    switch (key) {
      case 'gender': display.gender = shown; break;
      case 'age': display.age = shown; break;
      case 'school': display.school = shown; break;
      case 'region': display.region = shown; break;
      case 'occupation': display.occupation = shown; break;
      case 'interests': display.interests = shown; break;
    }
    this.draft.display = display;
  }
  private openProfileField(key: string): void {
    ++this.coverSequence; this.coverColor = '';
    ++this.editorSequence; this.profileField = key; this.hub.error = '';
    this.profileDraftBefore = JSON.parse(JSON.stringify(this.draft)) as ProfileMutation;
    this.editorFields = new ProfileEditorFields(this.draft);
    this.profileTopicsBefore = this.topicTexts.map((topic: Topic): Topic => ({ id: topic.id, text: topic.text }));
    this.profileMinutesBefore = this.statusMinutes;
    this.syncRoute('edit-profile');
  }
  private async saveProfileField(): Promise<void> {
    const key = this.profileField, sequence = this.editorSequence, draft = this.draft;
    const before = this.profileDraftBefore ?? draft;
    const patch = profileEditorPatch(key, this.editorFields, before);
    switch (key) {
      case 'avatar':
        if (draft.avatar !== before.avatar) { patch.avatar = draft.avatar; }
        if (draft.avatarMediaId !== before.avatarMediaId) { patch.avatarMediaId = draft.avatarMediaId; }
        break;
      case 'cover':
        if (draft.coverMediaId !== before.coverMediaId) { patch.coverMediaId = draft.coverMediaId; }
        if (draft.visibility.cover !== before.visibility.cover) { patch.visibility = { cover: draft.visibility.cover }; }
        break;
      case 'privacy': {
        const d = draft.display, old = before.display, v = draft.visibility, previous = before.visibility;
        patch.display = {
          gender: d.gender === old.gender ? undefined : d.gender, age: d.age === old.age ? undefined : d.age,
          school: d.school === old.school ? undefined : d.school, region: d.region === old.region ? undefined : d.region,
          occupation: d.occupation === old.occupation ? undefined : d.occupation, interests: d.interests === old.interests ? undefined : d.interests
        };
        patch.visibility = {
          gender: v.gender === previous.gender ? undefined : v.gender, age: v.age === previous.age ? undefined : v.age,
          school: v.school === previous.school ? undefined : v.school, region: v.region === previous.region ? undefined : v.region,
          occupation: v.occupation === previous.occupation ? undefined : v.occupation, interests: v.interests === previous.interests ? undefined : v.interests,
          bio: v.bio === previous.bio ? undefined : v.bio, chatPreferences: v.chatPreferences === previous.chatPreferences ? undefined : v.chatPreferences,
          online: v.online === previous.online ? undefined : v.online
        };
        if (JSON.stringify(patch.display) === '{}') { patch.display = undefined; }
        if (JSON.stringify(patch.visibility) === '{}') { patch.visibility = undefined; }
        break;
      }
      case 'status': patch.status = draft.status; break;
      case 'topics': patch.topics = this.topicTexts.filter((topic: Topic) => !!topic.text.trim()); break;
    }
    if (JSON.stringify(patch) === '{}') { this.goBack(); return; }
    await this.hub.saveProfile(patch, true);
    if (sequence === this.editorSequence && this.profileField === key && this.hub.route === 'edit-profile' && this.draft === draft && this.hub.ownProfile) {
      this.editProfile(this.hub.ownProfile); this.hub.error = '';
    }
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
    Text(text).fontSize(12).fontColor('#E8E3EE').wordBreak(WordBreak.BREAK_ALL)
      .constraintSize({maxWidth:Math.max(1,this.profileWidth - 44 - 7)})
      .padding({left:10,right:10,top:4,bottom:4}).backgroundColor('#44201B26').borderRadius(15).margin({ right: 7, bottom: 7 })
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
      }
      if (!previewing && profile.user.id !== this.vm.user?.id) {
        Button('拉黑设置').width('100%').height(44).fontSize(13).backgroundColor(Color.Transparent).fontColor(PURPLE).onClick(()=>{this.vm.blocks.open(profile.user);})
      }
    }.width('100%').padding({left:22,right:22,top:22,bottom:28}).backgroundColor(Paper.canvas).borderRadius({topLeft:24,topRight:24}).margin({top:-22})
  }
  @Builder
  profileHero(profile: SocialProfile, previewing: boolean = false) {
    Stack({ alignContent: Alignment.TopStart }) {
      if (profile.coverMediaId) {
        SecureImage({ mediaId: profile.coverMediaId, epoch: this.hub.mediaEpoch, widthValue: this.profileWidth,
          heightValue: previewing ? this.previewHeroHeight : this.profileHeroHeight, radius: 0, fallback: ' ', placeholderColor: Color.Transparent })
          .position({x:0,y:0}).hitTestBehavior(HitTestMode.None).accessibilityLevel('no-hide-descendants')
      }
      Column() {
        Row({ space: 9 }) {
          if (!previewing) {
            Button({ type: ButtonType.Circle }) { Image($r('app.media.auth_back')).width(21).height(21).fillColor(Color.White) }
              .width(44).height(44).backgroundColor('#18FFFFFF').accessibilityText('关闭个人主页').onClick(() => { this.goBack(); })
          }
          Blank()
          if (!previewing && profile.user.id === this.vm.user?.id) {
            Button('编辑主页').height(38).padding({left:14,right:14}).fontSize(13).backgroundColor('#28FFFFFF').fontColor(Color.White).onClick(() => { this.editProfile(profile); })
            Button({type:ButtonType.Circle}) { Image($r('app.media.typair_ui_settings')).width(20).height(20).fillColor(Color.White).accessibilityLevel('no') }
              .width(44).height(44).padding(0).backgroundColor('#18FFFFFF').accessibilityText('设置').onClick(() => { this.onSettings(); })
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
        if (profile.chatPreferences) {
          Text(`和我聊天时 · ${profile.chatPreferences}`).fontSize(12).lineHeight(21).fontColor('#E2DBEA')
            .width('100%').wordBreak(WordBreak.BREAK_ALL).margin({top:10})
        }
        }.width('100%').padding({left:22,right:22,bottom:48}).alignItems(HorizontalAlign.Start)
      }.width('100%').constraintSize({minHeight:coverHeroMinHeight(this.profileWidth)})
        .onAreaChange((_old: Area, area: Area) => {
          const height = Number(area.height);
          if (height <= 0) { return; }
          if (previewing) {
            if (height !== this.previewHeroHeight) { this.previewHeroHeight = height; }
          } else if (height !== this.profileHeroHeight) { this.profileHeroHeight = height; }
        })
    }.id('profile-cover').width('100%').backgroundColor('#40374C')
      .clip(true).accessibilityText('查看背景图').onClick(()=>{this.openProfilePhoto(profile,'cover',previewing);})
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
  profileEditorCard() {
    Column() {
      Stack({alignContent: Alignment.TopEnd}) {
        if (this.draft.coverMediaId) {
          SecureImage({mediaId:this.draft.coverMediaId,epoch:this.hub.mediaEpoch,
            widthValue:Math.max(1,this.profileWidth - 32),heightValue:92,radius:0,fallback:' '})
        }
        Button('换背景').fontSize(12).height(38).fontColor(INK).backgroundColor(Paper.card)
          .accessibilityText('更换背景图').margin({top:10,right:10}).onClick(() => { this.openProfileField('cover'); })
      }.width('100%').height(92).backgroundColor(Paper.tint)
      Row({space:12}) {
        Button({type:ButtonType.Circle}) {
          SecureImage({mediaId:this.draft.avatarMediaId,epoch:this.hub.mediaEpoch,widthValue:56,heightValue:56,radius:28,fallback:this.draft.avatar})
        }.width(56).height(56).backgroundColor(Color.Transparent).padding(0)
          .accessibilityText('更换头像').onClick(() => { this.openProfileField('avatar'); })
        Button({type:ButtonType.Normal}) {
          Row({space:10}) {
            Column({space:4}) {
              Text(this.draft.nickname).fontSize(17).fontWeight(FontWeight.Medium).fontColor(INK)
                .maxLines(1).textOverflow({overflow:TextOverflow.Ellipsis})
              Text('Typair ID · ' + (this.vm.user?.username || '')).fontSize(11).fontColor(MUTED)
                .maxLines(1).textOverflow({overflow:TextOverflow.Ellipsis})
              Text(this.draft.bio || '添加个性签名').fontSize(12).fontColor(MUTED)
                .maxLines(1).textOverflow({overflow:TextOverflow.Ellipsis})
            }.alignItems(HorizontalAlign.Start).layoutWeight(1)
            Image($r('app.media.typair_ui_chevron')).width(15).height(15).opacity(0.55).accessibilityLevel('no')
          }.width('100%')
        }.layoutWeight(1).padding({top:10,bottom:10}).backgroundColor(Color.Transparent)
          .accessibilityText('编辑名字与签名').onClick(() => { this.openProfileField('identity'); })
      }.width('100%').padding({left:16,right:16,top:2,bottom:12})
    }.width('100%').backgroundColor(Paper.card).borderRadius(18).clip(true)
  }

  @Builder
  profileGroupRow(key: string, summary: string, icon: Resource) {
    Button({type:ButtonType.Normal}) {
      Row({space:12}) {
        Stack() {
          Image(icon).width(18).height(18).fillColor(PURPLE).accessibilityLevel('no')
        }.width(36).height(36).backgroundColor(Paper.tint).borderRadius(11)
        Column({space:4}) {
          Text(this.editorTitle(key)).fontSize(15).fontWeight(FontWeight.Medium).fontColor(INK)
          Text(summary || '未填写').fontSize(12).fontColor(MUTED).maxLines(1).textOverflow({overflow:TextOverflow.Ellipsis})
        }.alignItems(HorizontalAlign.Start).layoutWeight(1)
        Image($r('app.media.typair_ui_chevron')).width(15).height(15).opacity(0.5).accessibilityLevel('no')
      }.width('100%')
    }.width('100%').constraintSize({minHeight:60}).padding({left:14,right:14,top:9,bottom:9})
      .backgroundColor(Color.Transparent).accessibilityText(this.editorTitle(key))
      .onClick(() => { this.openProfileField(key); })
  }

  @Builder
  profileEditorOverview() {
    this.profileEditorCard()
    Column() {
      this.profileGroupRow('basics', [this.draft.gender, this.draft.birthday || (this.draft.age === null ? '' : this.draft.age + ' 岁'), this.draft.region].filter((value: string) => !!value).join(' · '), $r('app.media.typair_ui_profile'))
      Divider().strokeWidth(0.5).color(Paper.line).margin({left:14,right:14})
      this.profileGroupRow('schoolWork', [this.draft.school, this.draft.occupation].filter((value: string) => !!value).join(' · '), $r('app.media.typair_ui_contacts'))
      Divider().strokeWidth(0.5).color(Paper.line).margin({left:14,right:14})
      this.profileGroupRow('interests', [this.draft.interests.join('、'), this.draft.chatPreferences].filter((value: string) => !!value).join(' · '), $r('app.media.typair_ui_message'))
      Divider().strokeWidth(0.5).color(Paper.line).margin({left:14,right:14})
      this.profileGroupRow('privacy', '标签与可见范围', $r('app.media.auth_eye'))
    }.width('100%').backgroundColor(Paper.card).borderRadius(18)
    Button('完成').width('100%').height(46).backgroundColor(PURPLE).fontColor(Color.White).borderRadius(14)
      .enabled(!this.hub.busy).onClick(() => { this.goBack(); })
  }

  @Builder
  profileTextField(label: string, value: string, limit: number, change: (text: string) => void) {
    Text(label).fontSize(13).fontColor(MUTED).width('100%')
    TextInput({text:value,placeholder:label}).width('100%').height(46).maxLength(limit).backgroundColor(Paper.field)
      .accessibilityText(label).onChange(change)
  }

  private genderOptions(): SelectOption[] {
    const values = PROFILE_GENDERS.includes(this.editorFields.gender) ? PROFILE_GENDERS : PROFILE_GENDERS.concat([this.editorFields.gender]);
    return values.map((value: string): SelectOption => ({value:value || '不填写'}));
  }

  private showBirthdayPicker(): void {
    const parsed = new Date(this.editorFields.birthday + 'T00:00:00');
    this.getUIContext().showDatePickerDialog({
      start:new Date('1896-01-01'), end:new Date(), selected:Number.isNaN(parsed.getTime()) ? new Date('2000-01-01') : parsed,
      onDateAccept:(date: Date) => {
        this.editorFields.birthday = date.getFullYear().toString() + '-' + (date.getMonth() + 1).toString().padStart(2,'0') + '-' + date.getDate().toString().padStart(2,'0');
      }
    });
  }

  @Builder
  profileGroupFields(key: string) {
    Column({space:9}) {
      if (key === 'identity') {
        this.profileTextField('名字', this.editorFields.nickname, 32, (value: string) => { this.editorFields.nickname = value; })
        Text('个性签名').fontSize(13).fontColor(MUTED).width('100%').margin({top:8})
        TextArea({text:this.editorFields.bio,placeholder:'个性签名'}).width('100%').height(90).maxLength(200)
          .backgroundColor(Paper.field).accessibilityText('个性签名').onChange((value: string) => { this.editorFields.bio = value; })
      } else if (key === 'basics') {
        Text('性别').fontSize(13).fontColor(MUTED).width('100%')
        Select(this.genderOptions()).width('100%')
          .selected(this.genderOptions().findIndex((option: SelectOption) => option.value === (this.editorFields.gender || '不填写')))
          .value(this.editorFields.gender || '不填写').accessibilityText('性别')
          .onSelect((index: number) => { if (index < PROFILE_GENDERS.length) { this.editorFields.gender = PROFILE_GENDERS[index]; } })
        this.profileTextField('生日', this.editorFields.birthday, 10, (value: string) => { this.editorFields.birthday = value; })
        this.button('选择生日', () => { this.showBirthdayPicker(); })
        this.hint('完整生日仅自己可见，开启年龄标签后主页展示年龄。')
        this.profileTextField('地区', this.editorFields.region, 80, (value: string) => { this.editorFields.region = value; })
      } else if (key === 'schoolWork') {
        this.profileTextField('学校', this.editorFields.school, 80, (value: string) => { this.editorFields.school = value; })
        this.profileTextField('职业', this.editorFields.occupation, 40, (value: string) => { this.editorFields.occupation = value; })
      } else if (key === 'interests') {
        this.profileTextField('爱好', this.editorFields.interests, 260, (value: string) => { this.editorFields.interests = value; })
        this.hint('用逗号分隔，最多 ' + MAX_PROFILE_INTERESTS + ' 个爱好，每个不超过 20 字。')
        Text('聊天偏好').fontSize(13).fontColor(MUTED).width('100%').margin({top:12})
        TextArea({text:this.editorFields.chatPreferences,placeholder:'聊天偏好'}).width('100%').height(92)
          .maxLength(Math.max(MAX_PROFILE_CHAT_PREFERENCES, this.draft.chatPreferences.length))
          .backgroundColor(Paper.field).accessibilityText('聊天偏好').onChange((value: string) => { this.editorFields.chatPreferences = value; })
        this.hint(this.editorFields.chatPreferences.length + ' / ' + MAX_PROFILE_CHAT_PREFERENCES + ' 字')
      }
    }.width('100%').padding(18).backgroundColor(Paper.card).borderRadius(18)
  }

  @Builder
  profileEditor(fieldMode: boolean = false, fieldKey: string = '') {
    Row({space:8}) {
      Button('‹').fontSize(29).width(52).height(44).fontColor(INK).backgroundColor(Color.Transparent).padding(0)
        .accessibilityText('返回').onClick(() => { this.goBack(); })
      Text(this.editorTitle(fieldKey)).fontSize(18).fontWeight(FontWeight.Medium).fontColor(INK).textAlign(TextAlign.Center).layoutWeight(1)
      if (!fieldMode) {
        Button('预览').width(52).height(44).padding(0).fontSize(14).fontColor(PURPLE).backgroundColor(Color.Transparent)
          .onClick(() => { this.openProfileField('preview'); })
      } else if (fieldKey !== 'preview') {
        Button('保存').width(52).height(44).padding(0).fontSize(14).fontColor(PURPLE).backgroundColor(Color.Transparent)
          .enabled(!this.hub.busy).onClick(() => { this.run(async () => { await this.saveProfileField(); }); })
      } else { Blank().width(52) }
    }.width('100%').padding({left:10,right:10,top:8,bottom:8}).backgroundColor(Paper.canvas)
    if (this.hub.error) { Text(this.hub.error).fontSize(13).fontColor('#B44162').width('100%').padding(12).backgroundColor('#FFF0F3') }
    Scroll() {
      Column({space:14}) {
        if (!fieldMode) { this.profileEditorOverview() }
        else if (fieldKey === 'preview') { this.profileHero(this.previewProfile(), true); this.profileHomeContent(this.previewProfile(), true) }
        else if (fieldKey === 'avatar' || fieldKey === 'cover') {
          Column({space:15}) {
            if (fieldKey === 'cover' && this.coverColor) {
              Stack(){}.id('profile-cover-preview').width(Math.min(360,this.profileWidth-72)).height(coverHeight(Math.min(360,this.profileWidth-72))).backgroundColor(this.coverColor).borderRadius(12)
            } else {
              SecureImage({mediaId:fieldKey === 'avatar' ? this.draft.avatarMediaId : this.draft.coverMediaId,epoch:this.hub.mediaEpoch,
                widthValue:fieldKey === 'avatar' ? 120 : Math.min(360,this.profileWidth-72),heightValue:fieldKey === 'avatar' ? 120 : coverHeight(Math.min(360,this.profileWidth-72)),
                radius:fieldKey === 'avatar' ? 60 : 12,fallback:fieldKey === 'avatar' ? this.draft.avatar : ' '})
            }
            this.button('选择图片并裁剪', () => { this.run(async () => { await this.chooseMedia(fieldKey, fieldKey); }); }, true)
            this.button('移除图片', () => { if (fieldKey === 'avatar') { this.draft.avatarMediaId = ''; } else { ++this.coverSequence; this.coverColor=''; this.draft.coverMediaId = ''; } })
            if (fieldKey === 'cover') {
              this.coverPalette()
              this.profileVisibilityRow('cover', '背景图可见范围')
            } else {
              this.profileTextField('备用头像文字或表情', this.draft.avatar, 16, (value: string) => { this.draft.avatar = value; })
            }
          }.width('100%').padding(18).backgroundColor(Paper.card).borderRadius(18)
        } else if (fieldKey === 'status') { Column({space:12}) { this.profileStatusEditor() }.width('100%').padding(18).backgroundColor(Paper.card).borderRadius(18) }
        else if (fieldKey === 'topics') { Column({space:12}) { this.profileTopicEditor() }.width('100%').padding(18).backgroundColor(Paper.card).borderRadius(18) }
        else if (fieldKey === 'privacy') { this.profileAdvancedEditor() }
        else { this.profileGroupFields(fieldKey) }
      }.width('100%').padding({left:fieldKey === 'preview' ? 0 : 16,right:fieldKey === 'preview' ? 0 : 16,top:4,bottom:30})
        .alignItems(HorizontalAlign.Start)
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
  private scopeIndex(key: string): number {
    return Math.max(0, ['public', 'friends', 'self'].indexOf(this.visibilityValue(key)));
  }
  @Builder
  profileVisibilityRow(key: string, label: string) {
    Row({space:10}) {
      Text(label).fontSize(14).fontColor(INK).layoutWeight(1)
      Select(SCOPE_OPTIONS).selected(this.scopeIndex(key)).value(SCOPE_OPTIONS[this.scopeIndex(key)].value as string)
        .accessibilityText(label).onSelect((index: number) => { this.setVisibility(key, index); })
    }.width('100%').constraintSize({minHeight:48})
  }
  @Builder
  profileAdvancedEditor() {
    this.section('可见范围')
    Column() {
      this.profileVisibilityRow('bio','个性签名')
      this.profileVisibilityRow('chatPreferences','聊天偏好')
      this.profileVisibilityRow('online','在线状态')
    }.width('100%').padding({left:16,right:16}).backgroundColor(Paper.card).borderRadius(18)
    this.section('主页标签')
    Column() {
      ForEach(visibilityFields.filter((field: VisibilityField) => TAG_FIELDS.includes(field.key)), (field: VisibilityField) => {
        Column() {
          Row() {
            Text('展示' + field.label + (field.key === 'interests' ? '' : '标签')).fontSize(14).fontColor(INK).layoutWeight(1)
            Toggle({type:ToggleType.Switch,isOn:this.tagShown(field.key) && (field.key !== 'age' || this.draft.age !== null || !!this.draft.birthday)})
              .selectedColor(PURPLE).enabled(field.key !== 'age' || this.draft.age !== null || !!this.draft.birthday)
              .accessibilityText('展示' + field.label).onChange((shown: boolean) => { this.setTagShown(field.key,shown); })
          }.width('100%').constraintSize({minHeight:44})
          this.profileVisibilityRow(field.key, field.label + '可见范围')
        }.width('100%').padding({top:6,bottom:6}).border({width:{bottom:0.5},color:Paper.line})
      }, (field: VisibilityField) => field.key)
    }.width('100%').padding({left:16,right:16}).backgroundColor(Paper.card).borderRadius(18)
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

