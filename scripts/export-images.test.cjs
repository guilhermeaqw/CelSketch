const {test} = require('node:test');
const assert = require('node:assert/strict');
const {exportImages} = require('../src/utils/layerResolver.ts');

test('export loads only effective cels, holds and stamps with at most four decodes', async t => {
  const seen = [];
  let active = 0, peak = 0;
  const original = global.Image;
  t.after(() => {global.Image = original;});
  global.Image = class extends EventTarget {
    set src(url) {
      seen.push(url);
      peak = Math.max(peak, ++active);
      setImmediate(() => {
        active--;
        this.complete = true;
        this.dispatchEvent(new Event('load'));
      });
    }
  };
  const image = imageDataUrl => ({tool:'image', imageDataUrl});
  const layers = [{holdFrames:true, frames:{1:[image('old')], 4:[image('now')], 6:[]}},
    {frames:{3:[image('held')], 7:[image('later')]}, celDurations:{3:3}},
    {frames:{5:[{pressureMapping:{stamp:{frames:['a','b','c','d'],overlays:[{frames:['e']}]}}}]}}];
  const session = exportImages();
  try {
    await session.prepareFrame(layers, 5);
    assert.deepEqual(seen.sort(), ['a','b','c','d','e','held','now']);
    assert.equal(peak, 4);
    await session.prepareFrame(layers, 6);
    assert.equal(seen.length, 7);
  } finally { session.release(); }
});
