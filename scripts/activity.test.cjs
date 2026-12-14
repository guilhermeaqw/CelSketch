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
