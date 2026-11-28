// Runs the exact native launch clock with a deterministic wall clock. It does
// not claim to simulate ArkUI rendering or operating-system splash dispatch.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const require = createRequire(import.meta.url);
const ts = require(resolve(process.env.CHAT_ING_DEVECO || 'D:/DevEco Studio', 'tools/hvigor/hvigor-ohos-plugin/node_modules/typescript'));
const sourcePath = resolve(dirname(fileURLToPath(import.meta.url)), '../entry/src/main/ets/model/StartupState.ets');

function clock() {
  let now = 100;
  let next = 1;
  const timers = new Map();
  const module = { exports: {} };
  const context = vm.createContext({
    Date: { now: () => now }, Observed: value => value,
    setInterval: callback => { const id = next++; timers.set(id, callback); return id; },
    clearInterval: id => timers.delete(id)
  });
  const output = ts.transpileModule(readFileSync(sourcePath, 'utf8'), { compilerOptions: {
    target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, experimentalDecorators: true
  } }).outputText;
  vm.runInContext(`(function(module,exports){${output}\n})`, context)(module, module.exports);
  return { state: new module.exports.StartupState(), timers,
    at: value => { now = 100 + value; for (const callback of [...timers.values()]) callback(); }
  };
}

test('native launch preserves the two quote pulses and the original split before wordmark travel', () => {
  const { state, at, timers } = clock(); state.start();
  at(410); assert.equal(state.quotePulse(false),4.8); assert.equal(state.quotePulse(true),0);
  at(1010); assert.equal(state.quotePulse(true),4.8);
  at(2000); assert.equal(state.separation(),0); assert.equal(state.wordmarkTravel(),0);
  at(2400); assert.equal(state.separation(),7.5); assert.equal(state.wordmarkTravel(),0);
  at(2800); assert.equal(state.separation(),15); assert.equal(state.wordmarkTravel(),0);
  at(3230); assert.equal(state.wordmarkTravel(),.5); assert.equal(state.iconOpacity(),0);
  assert.equal(state.revealing(),false); assert.equal(timers.size,1);
  at(3660); assert.equal(state.wordmarkTravel(),1); assert.equal(state.revealing(),true); assert.equal(state.overlayOpacity(),1);
  at(3790); assert.equal(state.overlayOpacity(),.5);
  at(3920); assert.equal(state.visible,false); assert.equal(timers.size,0);
});
test('native launch resumes wall time without duplicated timers or replay on recreation', () => {
  const { state, at, timers } = clock();state.start();at(700);state.start();assert.equal(timers.size,1);
  state.setForeground(false);assert.equal(timers.size,0);at(2000);state.setForeground(true);assert.equal(state.elapsed,2000);
  state.suspend();at(3200);state.start();assert.equal(state.elapsed,3200);assert.equal(timers.size,1);
  state.setForeground(false);at(9000);state.setForeground(true);assert.equal(state.visible,false);state.start();assert.equal(timers.size,0);
});
test('reduced motion keeps the brand static and dismisses the layer within 600ms', () => {
  const {state,at,timers}=clock();state.start(true);assert.equal(state.duration(),600);assert.equal(state.quotePulse(false),0);
  assert.equal(state.separation(),0);assert.equal(state.wordmarkTravel(),0);at(450);assert.equal(state.revealing(),true);
  at(525);assert.equal(state.overlayOpacity(),.5);at(600);assert.equal(state.visible,false);assert.equal(timers.size,0);
});
test('a late reduced motion preference shortens the current launch without replay', () => {
  const {state,at,timers}=clock();state.start();at(700);state.setReducedMotion(true);assert.equal(state.elapsed,600);
  assert.equal(state.visible,false);state.setReducedMotion(false);state.start();assert.equal(timers.size,0);
});