const {test} = require('node:test');
const assert = require('node:assert/strict');
const {buildSync} = require('esbuild');
const api = {exports:{}};
const code = buildSync({
  entryPoints:['src/components/canvas/perspectiveTransform.ts'],
  bundle:true, format:'cjs', write:false
}).outputFiles[0].text;
new Function('module',code)(api);
const {nearestQuadHandle, dragPerspective, validQuad, sameQuad, createQuadProjection} = api.exports;
const q = {tl:{x:0,y:0}, tr:{x:100,y:0}, br:{x:100,y:100}, bl:{x:0,y:100}};

test('nearest handle wins even when hit areas overlap', () => {
  assert.equal(nearestQuadHandle({x:49,y:0},q,0.1),'t');
  assert.equal(nearestQuadHandle({x:99,y:0},q,0.1),'tr');
  assert.equal(nearestQuadHandle({x:50,y:50},q,0.1),null);
});
test('perspective edge shears and symmetric drag locks the dominant axis', () => {
  const p = dragPerspective(q,'t',13,5,true,true);
  assert.deepEqual(p.tl,{x:13,y:0});
  assert.deepEqual(p.tr,{x:113,y:0});
  assert.deepEqual(p.bl,{x:-13,y:100});
  assert.deepEqual(q.tl,{x:0,y:0});
});
test('folds are clamped from both original and flipped winding', () => {
  for (const a of [q,{tl:q.tr,tr:q.tl,br:q.bl,bl:q.br}]) {
    for (const h of ['t','b','l','r','tl','tr','bl','br']) {
      for (const d of [-1000,1000]) {
        assert.ok(validQuad(dragPerspective(a,h,d,d,false,true)));
      }
    }
  }
  assert.equal(validQuad({...q,tl:q.br}),false);
  assert.equal(validQuad({...q,tr:{x:NaN,y:0}}),false);
  assert.equal(validQuad({...q,bl:q.br,br:q.bl}),false);
  assert.equal(dragPerspective(q,'r',Infinity,0,false,false),q);
});
test('subpixel steps count and returning to origin is a no-op', () => {
  const p = dragPerspective(q,'tl',0.01,0,false,false);
  assert.ok(!sameQuad(q,p));
  assert.ok(sameQuad(q,dragPerspective(p,'tl',-0.01,0,false,false)));
});
test('homography projects the center to the diagonal intersection', () => {
  const p = {...q,tl:{x:25,y:0},tr:{x:75,y:0}};
  const center = createQuadProjection(p)(0.5,0.5);
  assert.ok(Math.abs(center.x-50)<1e-8 && Math.abs(center.y-100/3)<1e-8);
});
