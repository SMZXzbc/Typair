import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import vm from 'node:vm';

const require = createRequire(import.meta.url);
const ts = require(resolve(process.env.CHAT_ING_DEVECO || 'D:/DevEco Studio', 'tools/hvigor/hvigor-ohos-plugin/node_modules/typescript'));

test('native reaction confirmation replacement and page disposal cancel obsolete callbacks without delaying actions', () => {
  const timers = new Map(); let nextTimer = 1; const module = { exports: {} };
  const context = vm.createContext({ Observed: value => value,
    setTimeout: callback => { const id = nextTimer++; timers.set(id, callback); return id; }, clearTimeout: id => timers.delete(id) });
  const output = ts.transpileModule(readFileSync(new URL('../entry/src/main/ets/model/TransientFeedback.ets', import.meta.url), 'utf8'),
    { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, experimentalDecorators: true } }).outputText;
  vm.runInContext(`(function(module,exports){${output}\n})`, context)(module, module.exports);
  const state = new module.exports.TransientFeedback();
  state.show('第一条回应已送到'); const alreadyQueued = [...timers.values()][0];
  assert.equal(state.text, '第一条回应已送到'); state.show('第二条回应已送到');
  assert.equal(timers.size, 1); alreadyQueued(); assert.equal(state.text, '第二条回应已送到', 'an old queued callback erased the latest acknowledgement');
  const leavingPage = [...timers.values()][0]; state.clear(); leavingPage();
  assert.equal(state.text, ''); assert.equal(timers.size, 0);
  state.show('回到页面后的新确认'); assert.equal(state.text, '回到页面后的新确认');
  [...timers.values()][0](); assert.equal(state.text, '');
});
