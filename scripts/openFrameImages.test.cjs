const { test } = require('node:test');
const assert = require('node:assert/strict');
const { openProject } = require('../src/utils/openProject.ts');
const cache = require('../src/utils/imageCache.ts');
const gov = require('../src/utils/memoryGovernor.ts');

const image = imageDataUrl => ({tool:'image', imageDataUrl});
const layer = (id, extra = {}) => ({
  id, type:'drawing', visible:true, opacity:1, holdFrames:true,
  frames:{1:[image(id)], 4:[image('future')]}, ...extra
});

async function decoded(t, layers) {
  const urls = [];
  const original = global.Image;
  t.after(() => {
    cache.retainSceneImages([[]]);
    gov.cancelMemoryEnforce();
    global.Image = original;
  });
  global.Image = class {
    complete = true;
    naturalWidth = 1920;
    naturalHeight = 1920;
    set src(url) { urls.push(url); }
  };
  const content = JSON.stringify({layers, playStart:3, totalFrames:4});
  const project = await openProject({content});
  assert.equal(JSON.stringify(project), content);
  return urls.sort();
}

test('opening skips clipped images on hidden and empty bases, keeps held cels and hidden masks', async t => {
  const layers = [
    layer('clipA', {clippingMask:true}), layer('hidden', {visible:false}),
    layer('clipB', {clippingMask:true}), layer('empty', {frames:{}}),
    layer('clipC', {clippingMask:true}), layer('base', {maskLayerId:'mask'}),
    layer('mask', {visible:false})
  ];
  assert.deepEqual(await decoded(t, layers), ['base','clipC','mask']);
  assert.equal(cache.imageCacheStats().bytes, 3 * 1920 * 1920 * 4);
});

test('an empty ordered paper still supports clipping, and shared URLs load once', async t => {
  const layers = [
    layer('clip', {clippingMask:true}), layer('page', {background:true, frames:{}}),
    layer('ink', {frames:{1:[image('ink'),image('clip')]}})
  ];
  assert.deepEqual(await decoded(t, layers), ['clip','ink']);
});
