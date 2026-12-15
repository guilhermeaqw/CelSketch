const { test } = require('node:test');
const assert = require('node:assert/strict');
const { frameAt } = require('../src/utils/stampTiming.ts');

function media(durations, speed = 1) {
  return { durations, frames: Array(durations.length).fill('url'), speed, spacing: 1 };
}

test('matches linear timing across boundaries, speeds and loops', () => {
  for (const durations of [[], [20], [0, 0], [0, 10, 0, 30], [17, 33, 50, 1, 99]]) {
    for (const speed of [0, 0.5, 1, 2]) {
      const stamp = media(durations, speed);
      const total = durations.reduce((a, b) => a + b, 0);
      for (let ms = -2; ms <= 800; ms += 0.5) {
        let t = (ms * speed) % total;
        const index = durations.findIndex(d => (t -= d) < 0);
        assert.equal(frameAt(stamp, ms), Math.max(0, index));
      }
    }
  }
});

test('shared media reads each duration once, even with different speeds', () => {
  let reads = 0;
  const durations = Array.from({ length: 1024 }, () => 10);
  const stamp = media(new Proxy(durations, {
    get(target, key) {
      if (/^\d+$/.test(String(key))) reads++;
      return target[key];
    },
  }));
  assert.equal(frameAt(stamp, 10239), 1023);
  assert.equal(frameAt({ ...stamp, speed: 2 }, 20), 4);
  assert.equal(reads, durations.length);
});

test('rebuilds after replacement or length change', () => {
  const stamp = media([10, 20]);
  assert.equal(frameAt(stamp, 15), 1);
  stamp.durations = [20, 10];
  assert.equal(frameAt(stamp, 15), 0);
  stamp.durations.push(40);
  stamp.frames.push('url');
  assert.equal(frameAt(stamp, 35), 2);
});
