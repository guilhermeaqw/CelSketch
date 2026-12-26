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

test('closing tabs preserves shared images, stamp overlays and pending exports', async t => {
  const { getCachedImage, retainSceneImages } = require('../src/utils/layerResolver.ts');
  const original = global.Image;
  global.Image = class { complete = true; naturalWidth = 10; };
  const job = exportImages();
  t.after(() => { job.release(); global.Image = original; });
  const image = imageDataUrl => ({tool:'image', imageDataUrl});
  const shared = getCachedImage('shared'), pinned = getCachedImage('pin');
  const overlay = getCachedImage('overlay'), discarded = getCachedImage('discarded');
  await job.prepareFrame([{frames:{1:[image('pin')]}}], 1);
  retainSceneImages([[{frames:{7:[image('shared'), {
    pressureMapping:{stamp:{frames:[], overlays:[{frames:['overlay']}]}}
  }]}}]]);
  assert.equal(getCachedImage('pin'), pinned);
  assert.equal(getCachedImage('shared'), shared);
  assert.equal(getCachedImage('overlay'), overlay);
  assert.notEqual(getCachedImage('discarded'), discarded);
  job.release();
  assert.notEqual(getCachedImage('pin'), pinned);
});

test('launcher holds every visible bitmap and mask through eviction, then releases them',async t=>{
  const {getCachedImage,retainSceneImages}=require('../src/utils/layerResolver.ts');
  const original=global.Image;
  const job=exportImages();
  t.after(()=>{job.release();global.Image=original});
  const seen=[];
  global.Image=class extends EventTarget {
    set src(url){seen.push(url);this.complete=true;this.naturalWidth=this.naturalHeight=2048;}
  };
  const drawing=(id,visible=true)=>({id,type:'drawing',visible,opacity:1,
    frames:{1:[{tool:'image',imageDataUrl:id}]}});
  const layers=Array.from({length:12},(_,i)=>drawing('icon'+i));
  layers[0].maskLayerId='alpha';
  layers.push(drawing('alpha',false),drawing('hidden',false));
  await job.pinPreview(layers,1);
  assert.equal(seen.length,13);
  assert.ok(seen.includes('alpha')&&!seen.includes('hidden'));
  retainSceneImages([]);
  const copy=getCachedImage('icon0');
  for(const url of [...seen])assert.ok(getCachedImage(url).complete);
  assert.equal(seen.length,13);
  job.release();
  assert.notEqual(getCachedImage('icon0'),copy);
});
