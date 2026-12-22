const { test } = require('node:test');
const assert = require('node:assert/strict');
const {readActivity} = require('../src/utils/activity.ts');

function load(t, data) {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: () => JSON.stringify(data) } });
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'localStorage', original);
    else delete globalThis.localStorage;
  });
  return readActivity();
}

test('discard draft time from a known day without losing saved work or warmup', t => {
  const projects = { 'file:art': {name:'Art', ms:5000}, warmup:{name:'Aquecimento',ms:2000} };
  assert.deepEqual(load(t, {days:{today:10000},projects:{...projects,'draft:a':{name:'A',ms:3000}}}),
    {days:{today:7000},projects});
});

test('draft-only history contributes no daily time', t => {
  assert.deepEqual(load(t, {days:{today:10,yesterday:20},projects:{'draft:a':{name:'A',ms:30}}}),
    {days:{},projects:{}});
});

test('preserve ambiguous daily totals without transferring draft time to saved projects', t => {
  const days = {today:10,yesterday:20};
  const projects = {'file:a':{name:'A',ms:15}};
  assert.deepEqual(load(t, {days, projects:{...projects,'draft:a':{name:'A',ms:15}}}),{days,projects});
});

const { createActivityClock } = require('../src/store/activityClock.ts');
const { activityKey } = require('../src/utils/activity.ts');
const noon = new Date(2026, 11, 17, 12).getTime();

function scene(id, paths) {
  return {
    activeSceneId: id, projectPath: paths[id] ?? null, projectName: id,
    openScenes: Object.entries(paths).map(([id, path]) => ({ id, name: id, path })),
    layers: [], showWelcome: !id
  };
}

function startClock(t, initial, start = noon) {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const storage = new Map();
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: key => storage.get(key), setItem: (key, value) => storage.set(key, value)
  } });
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'localStorage', original);
    else delete globalThis.localStorage;
  });
  return { clock: createActivityClock(initial, true, start), storage };
}

test('switch drafts and finish a background save exactly once', t => {
  const paths = { A: null, B: null };
  const { clock, storage } = startClock(t, scene('A', paths));
  clock.update(scene('B', paths), noon + 5000);
  clock.update(scene('A', paths), noon + 8000);
  clock.flush(noon + 10000);
  assert.equal(storage.has(activityKey), false);
  paths.B = 'b';
  clock.update(scene('A', paths), noon + 11000);
  assert.deepEqual(readActivity().projects, { 'file:b': { name: 'B', ms: 3000 } });
  paths.A = 'a';
  clock.update(scene('A', paths), noon + 12000);
  clock.update(scene('A', paths), noon + 13000);
  clock.update(scene('A', { ...paths, A: 'copy' }), noon + 15000);
  clock.flush(noon + 16000);
  assert.deepEqual(readActivity(), {
    days: { '2026-12-17': 16000 },
    projects: {
      'file:a': { name: 'A', ms: 12000 }, 'file:b': { name: 'B', ms: 3000 },
      'file:copy': { name: 'A', ms: 1000 }
    }
  });
});

test('closing background and active drafts discards both even if IDs are reused', t => {
  const { clock, storage } = startClock(t, scene('A', { A: null }));
  clock.update(scene('B', { A: null, B: null }), noon + 5000);
  clock.update(scene('B', { B: null }), noon + 6000);
  clock.update(scene('', {}), noon + 9000);
  clock.update(scene('A', { A: 'a', B: 'b' }), noon + 10000);
  assert.equal(storage.size, 0);
});

test('idle after 90 seconds, resume on interaction and exclude blur', t => {
  const { clock } = startClock(t, scene('A', { A: null }));
  for (let s = 10; s <= 100; s += 10) clock.flush(noon + s * 1000);
  clock.interact(noon + 105000);
  clock.focus(false, noon + 108000);
  clock.focus(true, noon + 120000);
  clock.update(scene('A', { A: 'a' }), noon + 122000);
  assert.equal(readActivity().projects['file:a'].ms, 95000);
});

test('warmup persists immediately and draft keeps its original days on save', t => {
  const start = new Date(2026, 11, 17, 23, 59, 55).getTime();
  const paths = { A: null, 'scene-warmup-1': null };
  const { clock } = startClock(t, scene('A', paths), start);
  clock.update(scene('scene-warmup-1', paths), start + 7000);
  clock.update(scene('A', paths), start + 10000);
  assert.deepEqual(readActivity(), {
    days: { '2026-12-18': 3000 }, projects: { warmup: { name: 'Aquecimento', ms: 3000 } }
  });
  clock.update(scene('A', { ...paths, A: 'a' }), start + 11000);
  assert.deepEqual(readActivity().days, { '2026-12-17': 5000, '2026-12-18': 6000 });
  assert.equal(readActivity().projects['file:a'].ms, 8000);
});

test('three active hours only enter the dashboard on first save', t => {
  const {clock,storage}=startClock(t,scene('A',{A:null}));
  const elapsed=3*60*60*1000;
  for(let ms=10000;ms<=elapsed;ms+=10000){
    clock.interact(noon+ms);
    clock.flush(noon+ms);
  }
  assert.equal(storage.has(activityKey),false);
  clock.update(scene('A',{A:'icon.celsketch'}),noon+elapsed);
  assert.equal(readActivity().projects['file:icon.celsketch'].ms,elapsed);
});

test('project clock reads live time without persisting or double counting drafts and saved tabs', t => {
  const paths = {A:null,B:'b'};
  const {clock,storage}=startClock(t,scene('A',paths));
  assert.equal(clock.elapsed(noon+5300),5300);
  clock.flush(noon+6000);
  assert.equal(clock.elapsed(noon+7000),7000);
  assert.equal(storage.size,0);
  paths.A='a';
  clock.update(scene('A',paths),noon+8000);
  assert.equal(clock.elapsed(noon+9000),9000);
  assert.equal(readActivity().projects['file:a'].ms,8000);
  clock.update(scene('B',paths),noon+10000);
  assert.equal(clock.elapsed(noon+11000),1000);
  clock.focus(false,noon+12000);
  assert.equal(clock.elapsed(noon+17000),2000);
  clock.update(scene('A',paths),noon+18000);
  assert.equal(clock.elapsed(noon+19000),10000);
});

test('project display stops at idle cutoff even when queried each second', t=>{
  const {clock}=startClock(t,scene('A',{A:'a'}));
  for(let i=1;i<=100;i++){
    if(i%10===0) clock.flush(noon+i*1000);
    assert.equal(clock.elapsed(noon+i*1000),Math.min(90,i)*1000);
  }
});
