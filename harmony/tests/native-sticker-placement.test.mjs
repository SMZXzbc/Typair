import test from 'node:test';
import assert from 'node:assert/strict';
import { nativeClient } from './native-runtime.mjs';
import { stickerFrame as webFrame, stickerPoint as webPoint } from '../../web/sticker-drag.js';

test('all 48 stickers preserve distinct manual release points in either pane', () => {
  const runtime = nativeClient();
  try {
    const { StickerDragState, stickerFrame } = runtime.loadSource('model/StickerDragState');
    const { STICKERS } = runtime.loadSource('model/ChatCatalog');
    const { safeLanding } = runtime.loadSource('model/StickerPlay');
    const scene = { x: 0, y: 36, width: 390, height: 740 };
    const peer = { x: 32, y: 140, width: 326, height: 240 };
    const own = { x: 32, y: 430, width: 326, height: 240 };
    assert.equal(STICKERS.length, 48);
    for (const sticker of STICKERS) {
      for (const [stage, target] of [[peer, 'recipient'], [own, 'sender']]) {
        for (const fraction of [.1, .5, .9]) {
          const x = stage.x + 86 + (stage.width - 172) * fraction;
          const y = stage.y + 95 + (stage.height - 190) * fraction;
          const drag = new StickerDragState();
          assert.equal(drag.begin(sticker.id, 'conversation', 'sender', 'stickers'), true);
          drag.moveBetween(peer, own, scene, x, y);
          const point = drag.take('conversation', 'sender');
          assert.equal(point.target, target);
          assert.equal(point.corner, undefined);
          const frame = stickerFrame(stage, point);
          assert.ok(Math.abs(frame.x + frame.width / 2 - x) < 1e-7);
          assert.ok(Math.abs(frame.y + frame.height / 2 - y) < 1e-7);
          assert.deepEqual({ ...frame }, webFrame(stage, webPoint(stage, x, y)));
          // A full text viewport used to force this same release into the corner.
          assert.equal(safeLanding(frame, stage, [stage]).width, 44);
        }
      }
    }
  } finally { runtime.chat.dispose(); runtime.social.dispose(); }
});

test('rapid repeated placements keep their newest location on both native clients', () => {
  const runtime = nativeClient(), chat = runtime.chat;
  try {
    chat.user = { id: 'sender', animations: true };
    chat.current = { id: 'conversation', type: 'friend', status: 'active', peer: { id: 'recipient', nickname: '乙' } };
    chat.page = 'live'; chat.foreground = true; chat.connected = true; chat.bothPresent = true;
    chat.ownText = '正在输入的文字';
    for (const sender of ['sender', 'recipient']) {
      for (const [index, point] of [{ x: .1, y: .2, target: 'recipient' }, { x: .9, y: .8, target: 'recipient' }].entries()) {
        chat.showLiveFeedback('jelly-hug', false, sender, `${sender}-${index}`, point);
        const moment = chat.stickerMoments.find(m => m.sender === sender);
        assert.equal(moment.point, point);
        assert.equal(moment.count, 1);
      }
    }
    assert.equal(chat.ownText, '正在输入的文字');
    assert.equal(chat.stickerMoments.length, 2);
  } finally { chat.dispose(); runtime.social.dispose(); }
});

test('edge drops stay inside the pane, compact panes work, and outside releases cancel', () => {
  const runtime = nativeClient();
  try {
    const { StickerDragState, stickerFrame } = runtime.loadSource('model/StickerDragState');
    for (const stage of [{ x: 32, y: 110, width: 326, height: 240 }, { x: 32, y: 110, width: 326, height: 140 }]) {
      for (const [x, y] of [[stage.x, stage.y], [stage.x + stage.width, stage.y + stage.height]]) {
        const drag = new StickerDragState(); drag.begin('doodle-hug', 'c', 'u', 'stickers'); drag.move(stage, x, y);
        const point = drag.take('c', 'u'), frame = stickerFrame(stage, point);
        assert.ok(frame.x >= stage.x && frame.y >= stage.y);
        assert.ok(frame.x + frame.width <= stage.x + stage.width && frame.y + frame.height <= stage.y + stage.height);
        assert.equal(point.corner, undefined);
      }
      const drag = new StickerDragState(); drag.begin('doodle-hug', 'c', 'u', 'stickers'); drag.move(stage, stage.x - 1, stage.y);
      assert.equal(drag.take('c', 'u'), null);
    }
  } finally { runtime.chat.dispose(); runtime.social.dispose(); }
});
