const test = require('node:test');
const assert = require('node:assert/strict');
const budget = require('./dense-budget.cjs');
test('dense gate bounds timer jitter, preserves median, event and stall limits', () => {
  const stable = Array(100).fill(16.6);
  const run = (frames,handler=[2]) => budget([16.7],frames,stable,handler).pass;
  assert.ok(run([...stable, ...Array(10).fill(17)]));
  assert.ok(!run([...stable,50]));
  assert.ok(!run([17]));
  assert.ok(!run(stable,[5]));
  assert.ok(!budget([75],stable,[19],[1]).pass);
  assert.throws(()=>run([]));
});
