const {test} = require('node:test');
const assert = require('node:assert/strict');
const {LiveComposition} = require('../src/components/canvas/liveComposition.ts');

// One premultiplied RGBA pixel per surface. Round each pass independently
// so regrouping translucent layers can change the comparison.
function over(dst, src, clipped = false) {
  const weight = clipped ? dst[3] / 255 : 1;
  return src.map((value, i) => Math.round(value * weight + dst[i] * (1 - src[3] / 255)));
}
function surface() {
  const canvas = {width:1, height:1, addEventListener(_, cb) { this.restore = cb; }};
  const ctx = {
    canvas, save(){}, restore(){}, resetTransform(){},
    clearRect(){ canvas.pixel = [0,0,0,0]; },
    drawImage(source){ canvas.pixel = over(canvas.pixel, source.pixel); }
  };
  canvas.getContext = () => ctx;
  return canvas;
}
function fixture(t) {
  const old = global.document;
  t.after(() => { if (old === undefined) delete global.document; else global.document = old; });
  const buffers = [];
  global.document = {createElement() {
    const canvas = surface();
    buffers.push(canvas);
    return canvas;
  }};
  const layers = Array.from({length:9}, (_,i) => ({
    type:i === 0 ? 'folder' : 'drawing', id:String(i), parentId:i ? '0' : undefined,
    clippingMask:[2,4,5,6,8].includes(i), pixel:[i*9,40,90-i*7,110+i*10]
  }));
  const cache = new LiveComposition();
  const share = {layers, frame:1, ready:()=>true};
  function draw(active, revision=1, stack=layers) {
    const ranges = [];
    function render(engine) {
      const target = surface().getContext();
      target.clearRect();
      engine.draw(target,stack,String(active),true,false,[revision],(ctx,start,end)=>{
        if (engine === cache) ranges.push([start,end]);
        for (let i=start;i<end;) {
          const base = stack[i++];
          if (base.type === 'folder') continue;
          assert.ok(!base.clippingMask, 'split clip group');
          let group = i-1 === active ? [212,0,0,230] : base.pixel;
          while (i<end && stack[i].clippingMask) {
            group = over(group, i === active ? [212,0,0,230] : stack[i].pixel, true);
            i++;
          }
          ctx.canvas.pixel = over(ctx.canvas.pixel,group);
        }
      },false,{width:1,height:1,share:{...share,layers:stack}});
      return target.canvas.pixel;
    }
    const actual = render(cache);
    assert.deepEqual(actual,render(new LiveComposition()));
    return {ranges,actual};
  }
  return {draw, layers, share, buffers};
}

const full = [[0,3],[3,7],[7,9]];
test('clipped siblings reuse both external groups and repaint the whole active group', t=>{
  const {draw} = fixture(t);
  const initial = draw(4);
  assert.deepEqual(initial.ranges,full);
  const next = draw(6);
  assert.notDeepEqual(next.actual,initial.actual);
  assert.deepEqual(next.ranges,[[3,7]]);
  assert.deepEqual(draw(5).ranges,[[3,7]]);
});

test('revision, changed layers, frame and restored surface invalidate cached pixels', t=>{
  const {draw,layers,share,buffers} = fixture(t);
  draw(4);
  buffers[0].restore();
  assert.deepEqual(draw(5).ranges,[[0,3],[3,7]]);
  assert.deepEqual(draw(4,2).ranges,full);
  share.frame++;
  assert.deepEqual(draw(6,2).ranges,full);
  const changed = layers.slice();
  changed[1] = {...layers[1], pixel:[0,245,0,255]};
  assert.deepEqual(draw(4,2,changed).ranges,full);
});

test('incomplete assets require replay on the affected side', t=>{
  const {draw,share} = fixture(t);
  share.ready = layer => layer.id !== '8';
  draw(4);
  assert.deepEqual(draw(6).ranges,[[3,7],[7,9]]);
});

test('switching between base and child keeps both external bands', t=>{
  const {draw} = fixture(t);
  const base = draw(3);
  const child = draw(5);
  assert.notDeepEqual(child.actual,base.actual);
  assert.deepEqual(child.ranges,[[3,7]]);
  assert.deepEqual(draw(3).ranges,[[3,7]]);
});

test('a forward switch appends the entire previous group without its preview', t=>{
  const {draw,layers} = fixture(t);
  layers.push({...layers[3],id:'9'}, {...layers[4],id:'10'});
  draw(5);
  assert.deepEqual(draw(8).ranges,[[3,7],[7,9],[9,11]]);
  assert.deepEqual(draw(5).ranges,[[0,3],[3,7],[7,11]]);
});

test('a blend boundary leaves only the unchanged side reusable', t=>{
  const {draw,layers} = fixture(t);
  layers[3].blendMode = 'multiply';
  draw(4);
  assert.deepEqual(draw(8).ranges,[[3,9]]);
  assert.deepEqual(draw(5).ranges,[[3,7],[7,9]]);
});

test('mask references and incomplete lower pixels prevent extension', t=>{
  const {draw,layers,share} = fixture(t);
  layers[7].maskLayerId = '4';
  draw(4);
  assert.deepEqual(draw(8).ranges,[[0,7],[7,9]]);
  const stack = layers.slice();
  stack[7] = {...layers[7],maskLayerId:undefined};
  share.ready = layer => layer.id !== '1';
  draw(4,2,stack);
  assert.deepEqual(draw(8,2,stack).ranges,[[0,7],[7,9]]);
});
