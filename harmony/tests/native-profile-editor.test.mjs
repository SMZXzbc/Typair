import test from 'node:test';
import assert from 'node:assert/strict';
import { nativeClient } from './native-runtime.mjs';

test('grouped profile edits save only changed fields and preserve existing long values until edited', () => {
  const runtime = nativeClient();
  try {
    const { ProfileMutation } = runtime.loadSource('model/SocialModels');
    const { ProfileEditorFields, profileEditorPatch } = runtime.loadSource('model/ProfileEditorFields');
    const profile = new ProfileMutation();
    profile.nickname = '原来的名字';
    profile.school = '原来的学校';
    profile.interests = ['音乐', '阅读', '散步', '摄影', '绘画', '旅行'];
    profile.chatPreferences = '慢'.repeat(61);

    const fields = new ProfileEditorFields(profile);
    fields.school = '新学校';
    fields.occupation = '学生';
    const payload = group => JSON.parse(JSON.stringify(profileEditorPatch(group, fields, profile)));
    assert.deepEqual(payload('schoolWork'), { school: '新学校', occupation: '学生' });
    assert.deepEqual(payload('interests'), {});

    fields.interests = '音乐，阅读，散步，摄影，绘画，旅行，美食';
    assert.throws(() => profileEditorPatch('interests', fields, profile), /最多填写 5 个爱好/);
    fields.interests = '音乐,阅读，音乐，散步';
    fields.chatPreferences = '快'.repeat(61);
    assert.throws(() => profileEditorPatch('interests', fields, profile), /最多填写 60 字/);
    fields.chatPreferences = '慢'.repeat(60);
    assert.deepEqual(payload('interests'), {
      interests: ['音乐', '阅读', '散步'], chatPreferences: '慢'.repeat(60)
    });

    fields.birthday = '2001-02-29';
    assert.throws(() => profileEditorPatch('basics', fields, profile), /请填写有效生日/);
    fields.birthday = '2000-02-29';
    fields.region = '广东';
    assert.deepEqual(payload('basics'), { birthday: '2000-02-29', region: '广东' });
    assert.equal(profile.region, '');
  } finally {
    runtime.social.dispose();
    runtime.chat.dispose();
  }
});
