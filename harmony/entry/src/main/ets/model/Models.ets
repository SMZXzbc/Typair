import {TextMark,TextSelection,MarkSnapshot} from './TextMarks';
import { WritingStyle } from './WritingCore';
import { PaperPoint } from './PaperStars';
import { SamePageSnapshot } from './SamePageStore';
import { ConsentAck } from './LegalStore';
export interface User { presence?: string | null; presenceMode?: string; writingStyle?: WritingStyle; id: string; username: string; nickname: string; avatar: string; animations: boolean; avatarMediaId?: string; }
export interface ReferenceLocator { type: string; id: string; itemId?: string; }
export interface ResolvedReference { type: string; id: string; itemId?: string; available: boolean; label: string; text: string; mediaIds: string[]; }
export interface ChatMedia { id: string; kind: string; mime: string; width: number; height: number; durationMs: number; size: number; }
export interface ChatLocation { latitude: number; longitude: number; accuracy: number; label: string; }
export interface MessageReply { id: string; senderId: string; text: string; available: boolean; }
export interface MessageReaction { emoji: string; userIds: string[]; }
export interface StickerTrailPoint { x: number; y: number; }
export interface StickerInteraction {userId:string;action:string;createdAt:string;}
export interface StickerInteractionResult {message:Message;event?:EventData;}
export interface StickerPlacement { corner?:boolean; x: number; y: number; target?: string; trail?: StickerTrailPoint[]; }
export interface DraftFence { clientId: string; revision: number; }
export interface Message {draftFence?:DraftFence;textMarks?:TextMark[]; stickerInteractions?:StickerInteraction[]; location?: ChatLocation | null; writingStyle?: WritingStyle; id: string; conversationId: string; senderId: string; clientMessageId: string; text: string; createdAt: string; sequence?: number; reference?: ResolvedReference; kind?: string; stickerId?: string | null; placement?: StickerPlacement | null; media?: ChatMedia[]; replyTo?: MessageReply | null; reactions?: MessageReaction[]; effect?: string | null; }
export interface ChatPreferences { stickerHaptics?:boolean; writerFont?: string;writerInk?: string;readerFont?: string; layout: string; favoriteEmoji: string[]; recentEmoji: string[]; favoriteStickers: string[]; recentStickers: string[]; stickerPack: string; }
export interface ChatExpression { id: string; ownerId: string; kind: string; value: string; label: string; }
export interface ExpressionResult { expressions: ChatExpression[]; }
export interface ChatCodeword { id: string; ownerId: string; phrase: string; effect: string; acceptedBy: string[]; enabled: boolean; }
export interface CodewordResult { codewords: ChatCodeword[]; }
export interface ChatSearchResult { messages: Message[]; }
export interface RoomRequest { id: string; nickname: string; expiresAt: number; }
export interface Conversation { selfAlias?: string; owner?: boolean; admission?: string; expiresAt?: number; leaseMs?: number; inviteExpiresAt?: number; roomVersion?: number; requests?: RoomRequest[]; id: string; type: string; title: string; status: string; peer: User | null; peerOnline?: boolean | null; inviteCode: string | null; lastMessage: Message | null; createdAt: string; unreadCount?: number; hidden?: boolean; markedUnread?: boolean; unreadVersion?: number; clearBeforeSequence?: number; clearVersion?: number; }
export interface ConversationListChange { conversationId: string; action?: string; hidden: boolean; markedUnread: boolean; clearBeforeSequence: number; clearVersion?: number; }
export interface FriendRequest { id: string; from: User; to: User; status: string; createdAt: string; }
export interface Requests { incoming: FriendRequest[]; outgoing: FriendRequest[]; }
export interface Bootstrap { samePage?: SamePageSnapshot; user: User; friends: User[]; requests: Requests; conversations: Conversation[]; conversationStates?: ConversationListChange[]; }
export interface AuthResult { token: string; user: User; }
export interface ConversationDetail { conversation: Conversation; lastMessages: Message[]; }
export interface HistoryResult { messages: Message[]; hasMore: boolean; hasNewer?: boolean; targetMessageId?: string; }
export interface ApiError { code: string; message: string; }
export interface Envelope<T> { data?: T; error?: ApiError; }
export interface Presence { roomVersion?:number; roomExpiresAt?: number; roomLeaseMs?: number; peerPresent: boolean; bothPresent: boolean; peerSharing?: boolean; }
export interface EventData {point?:PaperPoint;presenceChanged?: boolean;textMarks?:TextMark[];selection?:TextSelection;stickerId?:string;placement?:StickerPlacement;createdAt?:string; writingStyle?: WritingStyle; accessChanged?: boolean;
  action?: string; hidden?: boolean; markedUnread?: boolean; clearBeforeSequence?: number; clearVersion?: number;
  clientId?: string; conversationId?: string; userId?: string; text?: string; revision?: number;
  peerPresent?: boolean; bothPresent?: boolean; peerSharing?: boolean; peerChallengeVisit?: string; message?: Message; messageId?: string; emoji?: string; eventId?: string;
}
export interface ServerEvent { type: string; data: EventData; eventId?: string; }
export interface LoginBody { username: string; password: string; nickname?: string; consent?: ConsentAck | null; }
export interface ProfileBody { nickname: string; avatar: string; animations: boolean; }
export interface UserIdBody { userId: string; }
export interface JoinBody { inviteCode: string; alias?: string; privacyVersion?:number; }
export interface PresenceBody { clientId: string; conversationId: string | null; view: string; revision: number; shareDraft?: boolean; inChallenge?: boolean; }
export interface DraftBody {textMarks?:TextMark[];selection?:TextSelection; clientId: string; text: string; revision: number; }
export interface SendBody {textMarks?:TextMark[]; location?: ChatLocation; text: string; clientMessageId: string; clientId?: string; draftRevision?: number; reference?: ReferenceLocator; stickerId?: string; placement?: StickerPlacement; mediaIds?: string[]; replyToMessageId?: string; }
export interface Ok { ok: boolean; }
export interface ServerCapabilities { privateRooms?: number; }
export interface Health { ok: boolean; capabilities?: ServerCapabilities; }
export interface OutgoingSentence {
  id: string; conversationId: string; body: SendBody; state: string; error: string;
  text: string; label: string; media: ChatMedia[]; reply: Message | null; reference: ReferenceLocator | null;
}
export class DraftState {
  editingId: string = '';
  awaitingInput: boolean = false;
  textMarks:TextMark[]=[];
  selection:TextSelection={start:0,end:0,direction:'forward',focused:false};
  markUndo:MarkSnapshot[]=[];
  compositionBase:MarkSnapshot|null=null;
  initialized: boolean = false;
  shareDraft: boolean = true;
  composing: boolean = false;
  text: string = '';
  sent: boolean = false;
  pendingId: string = '';
  pendingText: string = '';
  status: string = '准备说点什么';
  revision: number = 0;
  reference: ReferenceLocator | null = null;
  referenceLabel: string = '';
  stickerId: string = '';
  media: ChatMedia[] = [];
  reply: Message | null = null;
  pendingFingerprint: string = '';
  previewing: boolean = false;
  uploading: number = 0;
}

export interface HistoryViewport { id: string; offset: number; }
