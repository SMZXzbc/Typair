import { Conversation, Message } from './Models';

export interface SavedSession { origin: string; token: string; }
export interface SessionVault {
  read(): SavedSession | null;
  write(session: SavedSession): void;
  clear(): void;
}
export function sessionToken(session: SavedSession | null, origin: string): string {
  if (!session || typeof session.origin !== 'string' || typeof session.token !== 'string') { return ''; }
  const clean = (value: string): string => value.trim().replace(/\/+$/, '').toLowerCase();
  return clean(session.origin) === clean(origin) && /^[A-Za-z0-9_-]{32,128}$/.test(session.token) ? session.token : '';
}
export interface FriendNotice { conversationId: string; userId: string; messageId: string; }
export interface MessageNotifier {
  enable(): Promise<boolean>;
  isEnabled(): Promise<boolean>;
  publish(notice: FriendNotice): Promise<void>;
  cancelConversation(id: string): void;
  clear(): void;
}

// Only live, formal friend events qualify. History/bootstrap/drafts never enter here.
export class FriendNoticeGate {
  private seen: Set<string> = new Set();
  clear(): void { this.seen.clear(); }
  take(message: Message, conversation: Conversation | null, userId: string, enabled: boolean,
    foreground: boolean, page: string, currentId: string): FriendNotice | null {
    if (this.seen.has(message.id)) { return null; }
    this.seen.add(message.id);
    if (this.seen.size > 1024) { this.seen.delete(this.seen.values().next().value as string); }
    if (!enabled || !foreground || !userId || message.senderId === userId || !conversation ||
      conversation.type !== 'friend' || conversation.status !== 'active' || conversation.peer?.id !== message.senderId ||
      message.conversationId !== conversation.id || (message.sequence || 0) <= (conversation.clearBeforeSequence || 0) ||
      currentId === conversation.id && ['live', 'history'].includes(page)) { return null; }
    return { conversationId: conversation.id, userId: userId, messageId: message.id };
  }
}

export interface FirstConversation { title: string; text: string; primary: string; action: string; }
export function firstConversation(friends: number, incoming: number, outgoing: number): FirstConversation {
  if (incoming > 0) { return { title: '有朋友在等你', text: '查看好友申请，接受后就能开始聊天。', primary: '查看好友申请', action: 'requests' }; }
  if (friends > 0) { return { title: '选一位朋友，聊聊近况', text: '你们的正式消息会留在这里，随时可以回来。', primary: '选择朋友', action: 'contacts' }; }
  if (outgoing > 0) { return { title: '申请已经送达', text: '等朋友接受申请，就能拥有共同的聊天空间。', primary: '查看好友申请', action: 'requests' }; }
  return { title: '把这一页，留给想聊的人', text: '添加朋友，或把你的 Typair ID 分享给对方。', primary: '添加朋友', action: 'add' };
}
