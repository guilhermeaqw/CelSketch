const fs = require('node:fs');
const assert = require('node:assert/strict');
const { test } = require('node:test');

// Load a TS/TSX module with stubbed imports, same approach as activityLog.test.cjs.
function load(file, loader, stubs) {
  const code = require('esbuild').transformSync(fs.readFileSync(file, 'utf8'), { loader, format: 'cjs' }).code;
  const mod = { exports: {} };
  new Function('module', 'require', code)(mod, id => {
    if (id in stubs) return stubs[id];
    if (id.endsWith('.css')) return {};
    return require(id);
  });
  return mod.exports;
}

function loadPoll() {
  let effect;
  const react = {
    useRef: initial => ({ current: initial }),
    useEffect: fn => { effect = fn; },
    useLayoutEffect: () => {},
    useState: initial => [initial, () => {}],
  };
  const mod = load('src/components/UpdateOffer.tsx', 'tsx', {
    react,
    'lucide-react': { AlertTriangle: () => null, Download: () => null, X: () => null },
    './canvas/useTimelapseCapture': { flushRecording: async () => {} },
    '../store/useHarmonyStore': { useHarmonyStore: () => false },
    '../utils/projectSave': { saveOpenScenes: async () => true },
  });
  return { useUpdatePoll: mod.useUpdatePoll, runEffect: () => effect() };
}

// Fake window/document/navigator/Date.now around one mounted poll.
function mount(useUpdatePoll, runEffect, args) {
  const listeners = {};
  const idle = [];
  let now = 1_000_000;
  const realNow = Date.now;
  Date.now = () => now;
  Object.defineProperty(globalThis, 'navigator', { value: { onLine: true }, configurable: true });
  globalThis.document = { hidden: false,addEventListener:(name,fn)=>{listeners[name]=fn},removeEventListener:()=>{} };
  globalThis.window = {
    setInterval: () => 1,
    clearInterval: () => {},
    setTimeout: (fn) => { idle.push(fn); return idle.length; },
    clearTimeout: () => {},
    requestIdleCallback: fn => { idle.push(fn); return idle.length; },
    cancelIdleCallback: () => {},
    addEventListener: (name, fn) => { listeners[name] = fn; },
    removeEventListener: () => {},
  };
  let checks = 0;
  useUpdatePoll(true, () => { checks += 1; }, ...args);
  const cleanup = runEffect();
  return {
    get checks() { return checks; },
    advance(ms) { now += ms; },
    focus() { listeners.focus(); },
    online:()=>listeners.online(),
    visibility:()=>listeners.visibilitychange(),
    flushIdle() { while (idle.length) idle.shift()(); },
    setHidden(value) { globalThis.document.hidden = value; },
    done() { cleanup(); Date.now = realNow; },
  };
}

test('editor poll: focus does not re-check inside 15 min, idle check after, hidden never checks', () => {
  const { useUpdatePoll, runEffect } = loadPoll();
  const poll = mount(useUpdatePoll, runEffect, [15 * 60000, 15 * 60000]);
  try {
    poll.advance(61000); // alt-tab back after a minute: old code checked here
    poll.focus(); poll.flushIdle();
    assert.equal(poll.checks, 0);

    poll.advance(15 * 60000);
    poll.focus();
    assert.equal(poll.checks, 0, 'check is deferred to idle time');
    poll.flushIdle();
    assert.equal(poll.checks, 1);

    poll.focus(); poll.flushIdle();
    assert.equal(poll.checks, 1, 'no repeat right after a check');

    poll.advance(16 * 60000);
    poll.setHidden(true);
    poll.focus(); poll.flushIdle();
    assert.equal(poll.checks, 1, 'hidden window does not check');
    poll.setHidden(false);
    poll.focus(); poll.flushIdle();
    assert.equal(poll.checks, 2, 'hidden attempt did not consume the slot');
  } finally { poll.done(); }
});

test('launcher defaults stay eager: focus re-checks after 60 s', () => {
  const { useUpdatePoll, runEffect } = loadPoll();
  const poll = mount(useUpdatePoll, runEffect, []);
  try {
    poll.advance(59000);
    poll.focus(); poll.flushIdle();
    assert.equal(poll.checks, 0);
    poll.advance(2000);
    poll.focus(); poll.flushIdle();
    assert.equal(poll.checks, 1);
  } finally { poll.done(); }
});

test('updater:check shares one in-flight network check between callers', async () => {
  let calls = 0;
  let release;
  const handlers = {};
  const result = { latestVersion: '9.9.9', updateAvailable: false };
  const mod = load('electron/updateIpc.ts', 'ts', {
    electron: { app: { getPath: () => '/tmp', quit: () => {} }, ipcMain: { handle: (name, fn) => { handlers[name] = fn; } } },
    './updateResume': { resumeFile: () => undefined },
    './atomicFileWriter': { writeFileAtomic: async () => {} },
    './updater': {
      checkForUpdates: () => { calls += 1; return new Promise(resolve => { release = () => resolve(result); }); },
      downloadUpdate: async () => ({}),
      cancelActiveDownload: () => {},
      installDownloadedUpdate: async () => ({ ok: true }),
    },
  });
  mod.registerUpdateIpc({ editor: () => null, launcher: () => null, prepareQuit: () => {} }, '/tmp/marker');
  const check = handlers['updater:check'];
  const event = { sender: {} };
  const first = check(event);
  const second = check(event);
  assert.equal(calls, 1, 'concurrent editor+launcher checks collapse into one');
  release();
  assert.equal((await first).latestVersion, '9.9.9');
  assert.equal((await second).latestVersion, '9.9.9');
  const third = check(event);
  assert.equal(calls, 2, 'a later check runs fresh, no stale cache');
  release();
  await third;
});

test('launcher restores automatic checks after reconnect and visibility changes',()=>{
 const {useUpdatePoll,runEffect}=loadPoll();
 const poll=mount(useUpdatePoll,runEffect,[60000,15000,true]);
 try{
   poll.online();poll.focus();poll.flushIdle();
   assert.equal(poll.checks,1);
   poll.advance(16000);poll.setHidden(true);poll.visibility();poll.flushIdle();
   assert.equal(poll.checks,1);
   poll.setHidden(false);poll.visibility();poll.focus();poll.flushIdle();
   assert.equal(poll.checks,2);
 }finally{poll.done()}
});

test('launcher checks on startup even if preferences hang and app info fails',async()=>{
 const effects=[],states=[];
 const prev=globalThis.window;
 let checks=0;
 globalThis.window={harmonyAPI:{
   getAppInfo:async()=>{throw Error('offline')},
   getLauncherPrefs:()=>new Promise(()=>{}),
   checkForUpdates:async()=>{checks++;return {updateAvailable:true,latestVersion:'9.9.9'}}
 }};
 try{
   const {useLauncherUpdates}=load('src/components/useLauncherUpdates.ts','ts',{
     react:{useState:v=>[v,n=>states.push(n)],useRef:current=>({current}),useEffect:f=>effects.push(f)},
     './UpdateOffer':{useUpdatePoll:()=>{}},
     './launcherUpdateIntegrity':{hasVerifiedSource:()=>false},
     './ReleaseNotesBody':{}
   });
   useLauncherUpdates(false);
   const cleanup=effects.map(f=>f());
   await new Promise(r=>setImmediate(r));
   assert.equal(checks,1);
   assert.ok(states.includes('available'));
   cleanup.forEach(f=>f?.());
 }finally{globalThis.window=prev}
});
