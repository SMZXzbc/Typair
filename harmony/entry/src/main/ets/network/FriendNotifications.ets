import { notificationManager } from '@kit.NotificationKit';
import { common, wantAgent } from '@kit.AbilityKit';
import { FriendNotice, MessageNotifier } from '../model/Continuity';

export class FriendNotifications implements MessageNotifier {
  private context: common.UIAbilityContext;
  private epoch: number = 0;
  private nextId: number = 5000;
  private ids: Map<string, number> = new Map();
  private revisions: Map<string, number> = new Map();
  private active: () => boolean;
  private cancellation: Promise<void> = Promise.resolve();
  constructor(context: common.UIAbilityContext, active: () => boolean = (): boolean => true) {
    this.context = context; this.active = active; this.clear();
  }
  async isEnabled(): Promise<boolean> { return notificationManager.isNotificationEnabled(); }
  async enable(): Promise<boolean> {
    if (!await this.isEnabled()) { await notificationManager.requestEnableNotification(this.context); }
    return this.isEnabled();
  }
  async publish(notice: FriendNotice): Promise<void> {
    const epoch = this.epoch;
    const revision = this.revisions.get(notice.conversationId) || 0;
    let id = this.ids.get(notice.conversationId);
    if (id === undefined) { id = ++this.nextId; this.ids.set(notice.conversationId, id); }
    await this.cancellation;
    if (epoch !== this.epoch || revision !== (this.revisions.get(notice.conversationId) || 0) || !this.active()) { return; }
    if (!await this.isEnabled()) { return; }
    const agent = await wantAgent.getWantAgent({
      wants: [{ bundleName: this.context.abilityInfo.bundleName, abilityName: 'EntryAbility',
        parameters: { typairNotice: true, conversationId: notice.conversationId, noticeUserId: notice.userId } }],
      operationType: wantAgent.OperationType.START_ABILITY, requestCode: id,
      wantAgentFlags: [wantAgent.WantAgentFlags.UPDATE_PRESENT_FLAG, wantAgent.WantAgentFlags.CONSTANT_FLAG]
    });
    if (epoch !== this.epoch || revision !== (this.revisions.get(notice.conversationId) || 0) || !this.active()) { return; }
    await notificationManager.publish({ id: id, label: 'typair-friend', appMessageId: notice.messageId,
      slotType: 1, // SOCIAL_COMMUNICATION, shared numeric slot in the SDK's legacy request type.
      content: { notificationContentType: notificationManager.ContentType.NOTIFICATION_CONTENT_BASIC_TEXT,
        normal: { title: 'Typair', text: '你收到了一条好友消息' } }, wantAgent: agent });
    if (epoch !== this.epoch || revision !== (this.revisions.get(notice.conversationId) || 0) || !this.active()) {
      try { notificationManager.cancel(id, 'typair-friend').catch(() => {}); } catch (_) {}
    }
  }
  cancelConversation(id: string): void {
    this.revisions.set(id, (this.revisions.get(id) || 0) + 1);
    const value = this.ids.get(id);
    this.ids.delete(id);
    if (value !== undefined) { try { notificationManager.cancel(value, 'typair-friend').catch(() => {}); } catch (_) {} }
  }
  clear(): void {
    ++this.epoch; this.ids.clear(); this.revisions.clear();
    try { this.cancellation = notificationManager.cancelAll().catch(() => {}); }
    catch (_) { this.cancellation = Promise.resolve(); }
  }
}
