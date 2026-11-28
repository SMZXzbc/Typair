import { User, Conversation, Message } from './Models';
import { ChatCalendar } from './CalendarData';

export interface SocialStatus { text: string; availability: string; expiresAt: string | null; }
export interface Visibility { gender: string; age: string; school: string; region: string; occupation: string; bio: string; interests: string; chatPreferences: string; status: string; topics: string; cover: string; online: string; }
export interface ProfileDisplay { gender: boolean; age: boolean; school: boolean; region: boolean; occupation: boolean; interests: boolean; }
export interface Topic { id: string; text: string; }
export interface SocialProfile { user: User; avatarMediaId: string; coverMediaId: string; gender: string; birthday: string; school: string; region: string; occupation: string; display: ProfileDisplay; age: number | null; bio: string; interests: string[]; chatPreferences: string; status: SocialStatus; visibility: Visibility; topics: Topic[]; online: boolean | null; isFriend: boolean; chatCalendar?: ChatCalendar; }
export interface Summary { unreadNotifications: number; unreadMessages: number; }
export interface SocialSearch { users: User[]; conversations: Conversation[]; messages: Message[]; }
export interface Media { id: string; mime: string; width: number; height: number; size: number; }
export class ProfileMutation {
  nickname: string = '';
  avatar: string = '';
  animations: boolean = true;
  avatarMediaId: string = '';
  coverMediaId: string = '';
  gender: string = '';
  birthday: string = '';
  school: string = '';
  region: string = '';
  occupation: string = '';
  display: ProfileDisplay = { gender: true, age: true, school: false, region: false, occupation: false, interests: true };
  age: number | null = null;
  bio: string = '';
  interests: string[] = [];
  chatPreferences: string = '';
  status: SocialStatus = { text: '', availability: 'available', expiresAt: null };
  visibility: Visibility = { gender: 'friends', age: 'friends', school: 'friends', region: 'friends', occupation: 'friends', bio: 'friends', interests: 'friends', chatPreferences: 'friends', status: 'friends', topics: 'friends', cover: 'friends', online: 'friends' };
  topics: Topic[] = [];
}
export interface VisibilityField { key: string; label: string; }
export const visibilityFields: VisibilityField[] = [
  { key: 'gender', label: '性别' }, { key: 'age', label: '年龄' }, { key: 'bio', label: '个性签名' },
  { key: 'school', label: '学校' }, { key: 'region', label: '地区' }, { key: 'occupation', label: '职业' },
  { key: 'interests', label: '兴趣标签' }, { key: 'chatPreferences', label: '聊天偏好' },
  { key: 'cover', label: '封面' }, { key: 'online', label: '连接状态' }
];

export interface ProfilePatch {
  animations?: boolean;
  presenceMode?: string;
  nickname?: string; avatar?: string; avatarMediaId?: string; coverMediaId?: string;
  gender?: string; birthday?: string; school?: string; region?: string; occupation?: string;
  bio?: string; interests?: string[]; chatPreferences?: string; status?: SocialStatus; topics?: Topic[];
  display?: DisplayPatch; visibility?: VisibilityPatch;
}
export interface VisibilityPatch { gender?: string; age?: string; school?: string; region?: string; occupation?: string; bio?: string; interests?: string; chatPreferences?: string; status?: string; topics?: string; cover?: string; online?: string; }
export interface DisplayPatch { gender?: boolean; age?: boolean; school?: boolean; region?: boolean; occupation?: boolean; interests?: boolean; }
