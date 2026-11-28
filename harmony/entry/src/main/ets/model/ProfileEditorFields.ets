import { ProfileMutation, ProfilePatch } from './SocialModels';

export const MAX_PROFILE_INTERESTS: number = 5;
export const MAX_PROFILE_CHAT_PREFERENCES: number = 60;
export const PROFILE_GENDERS: string[] = ['', '男', '女', '其他', '不透露'];

export class ProfileEditorFields {
  nickname: string;
  bio: string;
  gender: string;
  birthday: string;
  region: string;
  school: string;
  occupation: string;
  interests: string;
  chatPreferences: string;

  constructor(profile: ProfileMutation) {
    this.nickname = profile.nickname;
    this.bio = profile.bio;
    this.gender = profile.gender;
    this.birthday = profile.birthday;
    this.region = profile.region;
    this.school = profile.school;
    this.occupation = profile.occupation;
    this.interests = profile.interests.join('，');
    this.chatPreferences = profile.chatPreferences;
  }
}

export function profileEditorPatch(group: string, values: ProfileEditorFields, before: ProfileMutation): ProfilePatch {
  const patch: ProfilePatch = {};
  switch (group) {
    case 'identity': {
      const nickname = values.nickname.trim();
      if (!nickname || nickname.length > 32) { throw new Error('名字需填写 1 至 32 字'); }
      if (nickname !== before.nickname.trim()) { patch.nickname = nickname; }
      if (values.bio.trim() !== before.bio.trim()) { patch.bio = values.bio.trim(); }
      break;
    }
    case 'basics': {
      const birthday = values.birthday.trim();
      if (birthday !== before.birthday) {
        if (birthday) {
          const day = new Date(birthday + 'T00:00:00Z');
          const today = new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);
          if (!/^\d{4}-\d{2}-\d{2}$/.test(birthday) || Number.isNaN(day.getTime()) ||
            day.toISOString().slice(0, 10) !== birthday || birthday > today) {
            throw new Error('请填写有效生日，格式为 YYYY-MM-DD');
          }
        }
        patch.birthday = birthday;
      }
      if (values.gender !== before.gender) { patch.gender = values.gender; }
      if (values.region.trim() !== before.region.trim()) { patch.region = values.region.trim(); }
      break;
    }
    case 'schoolWork':
      if (values.school.trim() !== before.school.trim()) { patch.school = values.school.trim(); }
      if (values.occupation.trim() !== before.occupation.trim()) { patch.occupation = values.occupation.trim(); }
      break;
    case 'interests': {
      if (values.interests.trim() !== before.interests.join('，').trim()) {
        const tags = Array.from(new Set(values.interests.split(/[，,]/).map((item: string) => item.trim()).filter((item: string) => !!item)));
        if (tags.length > MAX_PROFILE_INTERESTS || tags.some((item: string) => item.length > 20)) {
          throw new Error(`最多填写 ${MAX_PROFILE_INTERESTS} 个爱好，每个不超过 20 字`);
        }
        patch.interests = tags;
      }
      const preferences = values.chatPreferences.trim();
      if (preferences !== before.chatPreferences.trim()) {
        if (preferences.length > MAX_PROFILE_CHAT_PREFERENCES) {
          throw new Error(`聊天偏好最多填写 ${MAX_PROFILE_CHAT_PREFERENCES} 字`);
        }
        patch.chatPreferences = preferences;
      }
      break;
    }
  }
  return patch;
}
