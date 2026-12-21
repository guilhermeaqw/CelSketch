const { test } = require('node:test');
const assert = require('node:assert/strict');
const { attentionField } = require('../src/utils/visualAttention.ts');
const { renderThermal } = require('../src/utils/thermalView.ts');

function sample(fn) {
  const data = new Uint8ClampedArray(192*128*4);
  for (let y=0;y<128;y++) for (let x=0;x<192;x++) {
    const v=fn(x,y);
    data.set([v,v,v,255],4*(y*192+x));
  }
  const heat = attentionField(data,192,128);
  return { at:(x,y)=>heat[y*192+x], peak:Math.max(...heat) };
}

test('leading diagonals favour their shared destination over an equal target',()=>{
  const {at} = sample((x,y)=>{
    if(Math.hypot(x-48,y-64)<8 || Math.hypot(x-144,y-64)<8) return 220;
    const dx=Math.abs(x-48);
    return Math.abs(Math.abs(y-64)-dx*.65)<1.5 && dx>13 && dx<45 ? 100 : 30;
  });
  assert.ok(at(48,64)>at(144,64)+.05, [at(48,64),at(144,64)].join(','));
});

test('a long flat boundary and repeating detail do not force a hot focus',()=>{
  for (const {peak} of [sample(x=>x<96?20:230),sample((x,y)=>((x+y)%2)*255)]) {
    assert.ok(peak<.7, String(peak));
  }
});

test('four independent highlights can all compete, even with inverted values',()=>{
  const targets=[[48,32],[144,32],[48,96],[144,96]];
  for(const invert of [true,false]){
    const {at}=sample((x,y)=>targets.some(([u,v])=>Math.hypot(u-x,v-y)<9)===invert?30:225);
    for(const [x,y] of targets) assert.ok(at(x,y)>.85,String(at(x,y)));
    assert.ok(at(96,64)<.3);
  }
});

test('display keeps dark and bright peak regions equally hot and quiet whites cool',()=>{
  const data=new Uint8ClampedArray([0,0,0,255,255,255,255,255,255,255,255,255]);
  renderThermal({data,width:3,height:1},new Float32Array([1,1,0]),3,1);
  assert.deepEqual(data.slice(0,4),data.slice(4,8));
  assert.ok(data[8]<data[10]);
});
