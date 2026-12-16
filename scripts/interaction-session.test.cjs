const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const session = require('./interaction/session.cjs');

function fixture(t, mode) {
  const length = process.argv.length;
  process.argv.push('--pen', '--stress');
  t.after(() => { process.argv.length = length; });
  const clicks = [];
  const calls = [];
  let title;
  const rows = Array.from({ length: 1002 }, (_, index) => ({
    dataset: {
      moveLayer: 'layer-' + index,
      active: String(index === 0),
      selected: String(index === 0)
    },
    querySelector(selector) {
      if (selector !== '.layer-name' || index >= (mode === 'single' ? 1 : 3)) return null;
      return { click: () => {
        clicks.push(index);
        if (mode === 'ignored') return;
        for (const row of rows) {
          row.dataset.active = String(row === this);
          row.dataset.selected = String(row === this || mode === 'multiple');
        }
      } };
    }
  }));
  const panel = { querySelectorAll: () => rows, querySelector: () => null };
  const document = {
    querySelector(selector) {
      if (selector === '.panel-layers') return panel;
      if (selector === '.tool-btn.active') return { title };
      throw Error(selector);
    }
  };
  const invoke = () => session({
    js: async script => vm.runInNewContext(script, { document }),
    wc: { sendInputEvent({ keyCode }) { title = keyCode === 'B' ? 'Pincel' : 'Borracha'; } },
    wait: async () => {},
    pause: async () => {},
    run: async (...args) => {
      calls.push(args);
      if (args[0] === 'erase-0') rows.reverse();
      if (args[0] === 'draw-1') throw Error('end of unit test');
    }
  });
  return { invoke, clicks, calls };
}

test('pins target IDs across reordered rows and preserves measured inputs', async t => {
  const { invoke, clicks, calls } = fixture(t);
  await assert.rejects(invoke(), /end of unit test/);
  assert.deepEqual(clicks, [0, 1]);
  assert.deepEqual(calls, [
    ['before', 0], ['draw-0', 300, 20], ['erase-0', 120, 20], ['draw-1', 300, 20]
  ]);
});

test('ignored second click stops before drawing on the wrong layer', async t => {
  const { invoke, calls } = fixture(t, 'ignored');
  await assert.rejects(invoke(), /expected layer-1, active layer-0/);
  assert.equal(calls.at(-1)[0], 'erase-0');
});

test('rejects multiple selection before drawing', async t => {
  const { invoke, calls } = fixture(t, 'multiple');
  await assert.rejects(invoke(), /Layer switch failed/);
  assert.deepEqual(calls, [['before', 0]]);
});

test('a single mounted target cannot demonstrate a switch', async t => {
  const { invoke, clicks } = fixture(t, 'single');
  await assert.rejects(invoke(), /at least two distinct/);
  assert.deepEqual(clicks, []);
});
