import { AnimatorResult } from '@kit.ArkUI';
import { Paper } from '../model/PaperTheme';
import { chat, ChatStore } from '../model/ChatStore';
import { HuaweiAccountStore } from '../model/HuaweiAccountStore';

@Component
struct AuthQuotes {
  @Prop @Watch('restart') reduced: boolean = false;
  @State shift: number = 0;
  private animator: AnimatorResult | null = null;
  private restart(): void {
    this.animator?.cancel(); this.animator = null; this.shift = 0;
    if (this.reduced) { return; }
    this.animator = this.getUIContext().createAnimator({ duration: 800, easing: 'ease-in-out', delay: 0,
      fill: 'none', direction: 'alternate', iterations: -1, begin: 0, end: 2 });
    this.animator.onFrame = (value: number) => { this.shift = value; };
    this.animator.play();
  }
  aboutToAppear(): void { this.restart(); }
  aboutToDisappear(): void { this.animator?.cancel(); this.animator = null; }
  build() {
    Stack() {
      Image($r('app.media.typair_quote_one')).width(28).height(28).fillColor(Paper.purple).translate({ x: -this.shift, y: -this.shift })
      Image($r('app.media.typair_quote_two')).width(28).height(28).fillColor(Paper.purple).translate({ x: this.shift, y: this.shift })
    }.width(28).height(28).accessibilityLevel('no')
  }
}

@Component
export struct TypairAuth {
  @ObjectLink vm: ChatStore;
  @Link @Watch('modeChanged') register: boolean;
  onConnection: () => void = () => {};
  onEntering: () => void = () => {};
  @State username: string = '';
  @State nickname: string = '';
  @State password: string = '';
  @State confirmation: string = '';
  @State passwordVisible: boolean = false;
  @State confirmationVisible: boolean = false;
  @State recovery: boolean = false;
  @State private huawei: HuaweiAccountStore = new HuaweiAccountStore(chat);
  @State viewHeight: number = 780;
  @State bodyOpacity: number = 1;
  @State bodyOffset: number = 0;
  private mounted: boolean = true;
  private exitDeadline: number = -1;
  private finishExit: (() => void) | null = null;

  aboutToAppear(): void { this.mounted = true; this.huawei = new HuaweiAccountStore(this.vm); this.loadHuaweiStatus(); }
  aboutToDisappear(): void { this.mounted = false; this.huawei.dispose(); this.finishExit?.(); clearTimeout(this.exitDeadline); this.clearPasswordFields(); }
  private loadHuaweiStatus(): void {
    if (this.mounted && !this.register && !this.vm.user && !this.huawei.loading && !this.huawei.configured) {
      this.huawei.load();
    }
  }
  private modeChanged(): void { this.clearPasswordFields(); this.loadHuaweiStatus(); }
  private switchMode(register: boolean): void {
    if (this.vm.busy) { return; }
    this.register = register; this.recovery = false; this.huawei.error = ''; this.vm.error = ''; this.vm.notice = ''; this.clearPasswordFields();
  }
  private clearPasswordFields(): void {
    this.password = ''; this.confirmation = ''; this.passwordVisible = false; this.confirmationVisible = false;
  }
  private hasLoginInput(): boolean {
    return this.username.trim().length > 0 && this.password.length > 0;
  }
  private leave(animations: boolean): Promise<void> {
    if (!animations || !this.mounted) { return Promise.resolve(); }
    return new Promise<void>((resolve: () => void) => {
      let finished: boolean = false;
      const done = (): void => {
        if (finished) { return; } finished = true; clearTimeout(this.exitDeadline); this.finishExit = null;
        if (this.mounted) { this.onEntering(); } resolve();
      };
      this.finishExit = done;
      // Losing a rendering surface cannot leave a valid login blocked.
      this.exitDeadline = setTimeout(done, 200);
      try {
        this.getUIContext().animateTo({ duration: 140, curve: Curve.EaseIn, onFinish: done }, () => {
          this.bodyOpacity = 0; this.bodyOffset = -6;
        });
      } catch (_) { done(); }
    });
  }
  private submit(): void {
    if (this.vm.busy) { return; }
    if (this.recovery) {
      this.vm.action(async () => {
        if (await this.huawei.resetPassword(this.username, this.password, this.confirmation) && this.mounted) {
          this.recovery = false; this.clearPasswordFields();
        }
      });
      return;
    }
    const registering = this.register, username = this.username, nickname = this.nickname;
    const password = this.password, confirmation = this.confirmation;
    this.vm.action(async () => {
      try {
        if (registering && !nickname.trim()) { throw new Error('请输入昵称'); }
        if (registering && password !== confirmation) { throw new Error('两次输入的密码不一致'); }
        await this.vm.authenticate(username, password, nickname, registering,
          async (animations: boolean): Promise<void> => { await this.leave(animations); });
        this.register = false; this.clearPasswordFields();
      } finally { if (this.mounted) { this.bodyOpacity = 1; this.bodyOffset = 0; } }
    });
  }
  private huaweiLogin(): void {
    this.vm.action(async () => {
      try { await this.vm.authenticateWithHuawei(async (animations: boolean): Promise<void> => { await this.leave(animations); }, (): boolean => this.mounted); }
      finally { if (this.mounted) { this.bodyOpacity = 1; this.bodyOffset = 0; } }
    });
  }

  @Builder
  authToolbar() {
    Row() {
      Image($r('app.media.typair_wordmark')).width(58).height(21).objectFit(ImageFit.Contain).accessibilityText('Typair')
        .align(Alignment.TopStart).margin({ top: 12 })
      Blank()
      if (this.recovery) {
        Button({ type: ButtonType.Normal }) { Image($r('app.media.auth_back')).width(21).height(21).accessibilityLevel('no') }
          .width(44).height(44).backgroundColor(Color.Transparent).accessibilityText('返回登录')
          .enabled(!this.vm.busy).onClick(() => { this.switchMode(false); })
      }
      if (!this.vm.productionEndpoint) { Button({ type: ButtonType.Normal }) { Image($r('app.media.auth_settings')).width(19).height(19).accessibilityLevel('no') }
        .id('auth-connection').width(44).height(44).backgroundColor(Color.Transparent).accessibilityText('连接设置')
        .enabled(!this.vm.busy).onClick(this.onConnection) }
    }.height(58).width('100%').alignItems(VerticalAlign.Top)
  }

  @Builder
  nameField(nickname: boolean) {
    Column({ space: this.recovery ? 2 : 0 }) {
      Text(nickname ? '昵称' : this.recovery ? 'Typair ID' : '账号').fontSize(12).fontColor(Paper.muted)
      TextInput({ placeholder: nickname ? '怎么称呼你' : this.register ? '输入账号' : '输入你的账号', text: nickname ? this.nickname : this.username })
        .id(nickname ? 'auth-nickname' : 'auth-username').fontSize(16).fontColor(Paper.ink).placeholderColor(Paper.muted)
        .textAlign(TextAlign.Start).height(this.recovery ? 46 : 44).borderRadius(0).padding(0).backgroundColor(Color.Transparent)
        .maxLength(nickname ? 30 : 32).enabled(!this.vm.busy).enterKeyType(EnterKeyType.Next)
        .accessibilityText(nickname ? '昵称' : '账号，3至32位字母、数字、下划线、点或短横线')
        .onChange((value: string) => { if (nickname) { this.nickname = value; } else { this.username = value; } })
        .onSubmit(() => { this.getUIContext().getFocusController().requestFocus(!nickname && this.register ? 'auth-nickname' : 'auth-password'); })
        .border({ width: { bottom: 0.5 }, color: Paper.line })
    }.width('100%').alignItems(HorizontalAlign.Start)
  }

  private passwordPlaceholder(confirmation: boolean): string {
    if (confirmation) { return this.recovery ? '再次输入密码' : '再次输入'; }
    if (this.register) { return '至少 8 位'; }
    return this.recovery ? '设置密码，至少 8 位' : '输入密码';
  }

  @Builder
  passwordField(confirmation: boolean) {
    Column({ space: this.recovery ? 2 : 0 }) {
      Text(confirmation ? '确认密码' : this.recovery ? '新密码' : '密码').fontSize(12).fontColor(Paper.muted)
      Stack({ alignContent: Alignment.End }) {
        TextInput({ placeholder: this.passwordPlaceholder(confirmation), text: confirmation ? this.confirmation : this.password })
          .id(confirmation ? 'auth-confirm-password' : 'auth-password').type(InputType.Password).showPasswordIcon(false)
          .showPassword(confirmation ? this.confirmationVisible : this.passwordVisible)
          .fontSize(16).fontColor(Paper.ink).placeholderColor(Paper.muted).textAlign(TextAlign.Start)
          .padding({ left: 0, right: 44 }).height(this.recovery ? 46 : 44).borderRadius(0).backgroundColor(Color.Transparent).maxLength(128).enabled(!this.vm.busy)
          .accessibilityText(confirmation ? '确认密码' : this.recovery ? '新密码' : '密码').enterKeyType((this.register || this.recovery) && !confirmation ? EnterKeyType.Next : EnterKeyType.Done)
          .onChange((value: string) => { if (confirmation) { this.confirmation = value; } else { this.password = value; } })
          .onSubmit(() => { if ((this.register || this.recovery) && !confirmation) { this.getUIContext().getFocusController().requestFocus('auth-confirm-password'); } else { this.submit(); } })
        Button({ type: ButtonType.Normal }) {
          Image((confirmation ? this.confirmationVisible : this.passwordVisible) ? $r('app.media.auth_eye') : $r('app.media.auth_eye_off'))
            .width(19).height(19).accessibilityLevel('no')
        }.width(44).height(44).backgroundColor(Color.Transparent).enabled(!this.vm.busy)
          .accessibilityText((confirmation ? this.confirmationVisible : this.passwordVisible) ? (confirmation ? '隐藏确认密码' : '隐藏密码') : (confirmation ? '显示确认密码' : '显示密码'))
          .onClick(() => { if (confirmation) { this.confirmationVisible = !this.confirmationVisible; } else { this.passwordVisible = !this.passwordVisible; } })
      }.width('100%').height(this.recovery ? 46 : 44).border({ width: { bottom: 0.5 }, color: Paper.line })
    }.width('100%').alignItems(HorizontalAlign.Start)
  }

  @Builder
  submitButton(login: boolean) {
    Button({ type: login ? ButtonType.Circle : ButtonType.Normal }) {
      if (login) {
        if (this.vm.busy) { AuthQuotes({ reduced: this.vm.reducedMotion }) }
        else { Image($r('app.media.auth_arrow')).width(24).height(24).opacity(this.hasLoginInput() ? 1 : 0.65).accessibilityLevel('no') }
      } else {
        Row({ space: 12 }) {
          Text(this.recovery ? (this.vm.busy ? '正在验证' : '华为验证并重设密码') : this.vm.busy ? '正在创建' : '创建账号')
            .fontSize(14).fontColor(this.recovery ? '#51495F' : '#5A3E79')
          if (this.vm.busy) { AuthQuotes({ reduced: this.vm.reducedMotion }) }
          else if (this.recovery) { Image($r('app.media.auth_arrow')).width(17).height(17).accessibilityLevel('no') }
        }.justifyContent(FlexAlign.Center)
      }
    }.id('auth-submit').width(login ? 56 : '100%').height(login ? 56 : this.recovery ? 48 : 46).padding(0).alignSelf(ItemAlign.Center)
      .backgroundColor(this.recovery ? '#EFEDF2' : login && !this.hasLoginInput() && !this.vm.busy ? '#F0EBF1' : '#EAE0F3')
      .border({ width: this.recovery ? 0.5 : 0, color: '#DDD7E5' }).borderRadius(login ? 28 : 10)
      .margin({ top: this.recovery ? 28 : 22 }).enabled(!this.vm.busy)
      .accessibilityText(login ? (this.vm.busy ? '正在登录' : '登录') : this.recovery ? '华为验证并重设密码' : this.vm.busy ? '正在创建账号' : '创建账号')
      .onClick(() => { this.submit(); })
  }

  @Builder
  form() {
    Column({ space: this.register ? 10 : this.recovery ? 20 : 16 }) {
      this.nameField(false)
      if (this.register) { this.nameField(true) }
      this.passwordField(false)
      if (this.register || this.recovery) { this.passwordField(true) }
    }.width('100%')
    if (this.vm.error) { Text(this.vm.error).fontSize(12).fontColor('#AD506D').width('100%').margin({ top: 12 }).accessibilityText(this.vm.error) }
    if (this.huawei.error) { Text(this.huawei.error).fontSize(12).fontColor('#AD506D').width('100%').margin({ top: 12 }) }
    this.submitButton(!this.register && !this.recovery)
    if (this.vm.notice) { Text(this.vm.notice).fontSize(12).fontColor(Paper.purple).width('100%').margin({ top: 12 }) }
    if (!this.recovery) {
      Row({ space: 4 }) {
        Text(this.register ? '已有账号？' : '还没有账号？').fontSize(12).fontColor(Paper.muted)
        Button(this.register ? '登录' : '注册').id('auth-switch').height(44).padding({ left: 6, right: 6 })
          .backgroundColor(Color.Transparent).fontColor(Paper.purple).fontSize(12).enabled(!this.vm.busy)
          .onClick(() => { this.switchMode(!this.register); })
      }.width('100%').justifyContent(FlexAlign.Center).margin({ top: 4 })
    }
    if (!this.register && !this.recovery) {
      Row() {
        Button('华为账号登录').id('auth-huawei').height(44).backgroundColor(Color.Transparent).fontColor(Paper.purple).fontSize(13)
          .enabled(!this.vm.busy && this.huawei.configured).onClick(() => { this.huaweiLogin(); })
        Blank()
        Button('忘记密码').id('auth-forgot').height(44).backgroundColor(Color.Transparent).fontColor(Paper.muted).fontSize(12).enabled(!this.vm.busy).onClick(() => { this.recovery = true; this.huawei.error = ''; this.vm.error = ''; this.vm.notice = ''; this.clearPasswordFields(); })
      }.width('100%').margin({ top: 8 })
      if (!this.huawei.configured && !this.huawei.loading) {
        Button('华为服务暂不可用，点此重试').height(40).fontSize(11).fontColor(Paper.muted).backgroundColor(Color.Transparent).enabled(!this.vm.busy).onClick(() => { this.huawei.load(); })
      }
    }
  }
  build() {
    Scroll() {
      Column() {
        this.authToolbar()
        Column() {
          Text(this.register ? '创建账号' : this.recovery ? '找回密码' : '欢迎回来').fontFamily('TypairHand')
            .fontSize(this.register ? 26 : 29).fontColor(Paper.ink).width('100%').margin({ top: this.recovery ? 34 : 17 })
          if (this.recovery) { Text('使用已绑定的华为账号验证身份，重设你的 Typair 密码。').fontSize(13).fontColor(Paper.muted).lineHeight(23).width('100%').margin({ top: 14 }) }
          Column() { this.form() }.width('100%').margin({ top: this.register ? 17 : this.recovery ? 37 : 27 })
        }.width('100%').opacity(this.bodyOpacity).translate({ y: this.bodyOffset })
      }.width('100%').constraintSize({ minHeight: this.viewHeight }).padding({ left: 22, right: 22, bottom: 24 }).alignItems(HorizontalAlign.Start)
    }.width('100%').height('100%').scrollBar(BarState.Off).backgroundColor(Paper.canvas).layoutWeight(1)
      .onAreaChange((_old: Area, area: Area) => { const height = Number(area.height); if (height > 0) { this.viewHeight = height; } })
  }
}
