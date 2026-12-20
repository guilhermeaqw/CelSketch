const { test } = require('node:test');
const assert = require('node:assert/strict');
const { harness } = require('./deferredHarness.cjs');

test('quiet coalesces a burst of edits into one run after the last schedule', () => {
  const h = harness();
  const { createDeferredWork } = h.load('../src/utils/deferredWork.ts');
  let runs = 0;
  const work = createDeferredWork(() => runs++, { quietMs: 120, maxWaitMs: 1000 });
  work.schedule();
  h.advance(100);
  work.schedule();
  h.advance(100);
  assert.equal(runs, 0);
  assert.equal(h.idles.size, 0);
  h.advance(20);
  assert.equal(runs, 0, 'quiet ended but idle has not run yet');
  assert.equal(h.idles.size, 1);
  h.idle();
  assert.equal(runs, 1);
  assert.equal(work.pending(), false);
});

test('maxWait caps deferral during a continuous burst', () => {
  const h = harness();
  const { createDeferredWork } = h.load('../src/utils/deferredWork.ts');
  let runs = 0;
  const work = createDeferredWork(() => runs++, { quietMs: 120, maxWaitMs: 300 });
  work.schedule();
  for (let i = 0; i < 2; i++) {
    h.advance(100);
    work.schedule();
  }
  h.advance(100);
  assert.equal(h.now(), 300);
  assert.equal(h.idles.size, 1, 'cap reached: idle requested despite fresh edits');
  h.idle();
  assert.equal(runs, 1);
});

test('never runs while drawing, even past maxWait; runs after pen-up', () => {
  const h = harness();
  const { createDeferredWork } = h.load('../src/utils/deferredWork.ts');
  let runs = 0;
  const work = createDeferredWork(() => runs++, { quietMs: 50, maxWaitMs: 100 });
  h.sandbox.__celsketchDrawing = true;
  work.schedule();
  h.advance(5000);
  h.idle();
  assert.equal(runs, 0);
  assert.equal(work.pending(), true);
  h.sandbox.__celsketchDrawing = false;
  h.advance(90);
  assert.equal(h.idles.size, 1);
  h.idle();
  assert.equal(runs, 1);
});

test('short idle slices requeue until budget or timeout', () => {
  const h = harness();
  const { createDeferredWork } = h.load('../src/utils/deferredWork.ts');
  let runs = 0;
  const work = createDeferredWork(() => runs++, { quietMs: 10, maxWaitMs: 1000, minIdleMs: 4 });
  work.schedule();
  h.advance(10);
  h.idle(1);
  assert.equal(runs, 0);
  assert.equal(h.idles.size, 1, 'requeued for a better slice');
  h.idle(0, true);
  assert.equal(runs, 1, 'idle timeout forces the run');
});

test('flush runs now, cancel drops, task may reschedule itself', () => {
  const h = harness();
  const { createDeferredWork } = h.load('../src/utils/deferredWork.ts');
  const seen = [];
  const work = createDeferredWork(() => {
    seen.push(seen.length);
    if (seen.length === 1) work.schedule(0);
  }, { quietMs: 100 });
  work.schedule();
  work.flush();
  assert.deepEqual(seen, [0]);
  assert.equal(work.pending(), true, 'self-reschedule starts a new cycle');
  h.advance(0);
  h.idle();
  assert.deepEqual(seen, [0, 1]);
  work.schedule();
  work.cancel();
  h.advance(1000);
  h.idle();
  assert.deepEqual(seen, [0, 1]);
});

test('without requestIdleCallback it still leaves the pen-up frame', () => {
  const h = harness();
  const { createDeferredWork } = h.load('../src/utils/deferredWork.ts');
  delete h.sandbox.requestIdleCallback;
  let runs = 0;
  const work = createDeferredWork(() => runs++, { quietMs: 80 });
  work.schedule();
  h.advance(79);
  assert.equal(runs, 0);
  h.advance(1);
  assert.equal(runs, 1, 'runs in the macrotask right after quiet');
});
