const assert = require('node:assert/strict');
const vm = require('node:vm');
const { zoomBurst } = require('./zoomBurst.cjs');

async function run(activeFrames, settleMs = 100) {
  let now = 0;
  const canvas = {
    style: {},
    getBoundingClientRect: () => ({}),
    dispatchEvent() { this.style.transform = 'scale(2)'; },
  };
  return vm.runInNewContext('(' + zoomBurst.toString() + ')({ count: 1, settleMs })', {
    settleMs,
    document: { querySelector: () => canvas },
    WheelEvent: class {},
    performance: { now: () => now },
    requestAnimationFrame(callback) {
      setImmediate(() => {
        now += 10;
        canvas.style.transform = activeFrames.shift() ? 'scale(2)' : '';
        callback();
      });
    },
    cancelAnimationFrame() {},
  });
}

(async () => {
  // A renewed preview invalidates the first reset and its following frame.
  const result = await run([false, true, false, false, true, true, false]);
  assert.equal(result.transformSettledMs, 60);
  assert.equal(result.twoFramesAfterMs, 80);
  assert.equal(result.finalMs, 80);
  assert.equal(result.final.frames, 8);

  const timeout = await run([false, true, true], 20);
  assert.equal(timeout.transformSettledMs, null);
  assert.equal(timeout.twoFramesAfterMs, null);
  assert.equal(timeout.finalMs, 20);
})().catch(error => { console.error(error); process.exitCode = 1; });
