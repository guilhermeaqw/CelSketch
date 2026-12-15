const {test} = require('node:test');
const assert = require('node:assert/strict');
const {tonalValue, tonalTable, tonalPoints, applyTonalCurve} = require('../src/utils/tonalCurve.ts');

test('legacy midpoint matches the original cubic for every byte', () => {
  for (let mid=0; mid<256; mid++) {
    const a=mid/128, b=(255-mid)/127, slope=2*a*b/(a+b);
    const table=tonalTable(mid);
    for (let x=0; x<256; x++) {
      const left=x<=128, t=left?x/128:(x-128)/127, w=left?128:127, d=left?a:b;
      const y=(left?0:mid)+w*t*(d+(1-t)*(left?t*(d-slope):(1-t)*(slope-d)));
      assert.equal(table[x],Math.round(y));
    }
  }
});

test('control points override mid and preserve extrema without overshooting', () => {
  const points=[[35,180],[80,180],[110,35],[225,234]];
  const table=tonalTable(128,points);
  let x0=0, y0=0;
  for (const [x,y] of [...points,[255,255]]) {
    assert.equal(tonalValue(x,77,points),y);
    for(let i=x0;i<=x;i++) assert.ok(table[i]>=Math.min(y0,y)&&table[i]<=Math.max(y0,y));
    x0=x; y0=y;
  }
});

test('sort, clamp, discard malformed entries and keep last duplicate', () => {
  const points=[[220,300],[42,10],null,[42,78],[NaN,25],[0,26]];
  assert.deepEqual(tonalPoints(128,points),[[42,78],[220,255]]);
  assert.deepEqual(tonalPoints(90,[]),[[128,90]]);
  assert.deepEqual(tonalPoints(NaN),[[128,128]]);
  assert.deepEqual(points[0],[220,300]);
});

test('identity bypasses canvas work and custom RGB mapping preserves alpha', t => {
  const source={width:2,height:1};
  assert.equal(applyTonalCurve(source,128,[[44,44]]),source);
  const data=new Uint8ClampedArray([0,50,255,85,50,50,50,0]);
  const ctx={drawImage(){},getImageData:()=>({data}),putImageData(){}};
  const scratch={getContext:()=>ctx};
  global.document={createElement:()=>scratch};
  t.after(()=>{delete global.document});
  assert.equal(applyTonalCurve(source,128,[[50,130]]),scratch);
  assert.deepEqual([...data],[0,130,255,85,50,50,50,0]);
});
