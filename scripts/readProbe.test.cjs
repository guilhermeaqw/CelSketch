const test=require('node:test');
const assert=require('node:assert/strict');
const measure=require('./interaction/measureRead.cjs');

test('stress probe retains slow reads even when a stall comes after many fast samples',()=>{
  const reads=[];
  let clock=0;
  const invoke=require('node:vm').runInNewContext('('+measure.toString()+')',{
    performance:{timeOrigin:1000,now:()=>clock},window:{pixelReads:reads},document:{querySelector:()=>null}
  });
  const ctx={canvas:{closest:()=>null}};
  const result={};
  for(let index=1;index<=50;index++){
    const read=function(){
      assert.equal(this,ctx);
      clock+=index<30?1:index;
      return result;
    };
    assert.equal(invoke(ctx,read,[0,0,10,20],index),result);
  }
  assert.equal(reads.length,12);
  assert.deepEqual(reads.slice(0,3).map(r=>r.index),[1,2,3]);
  assert.deepEqual(reads.slice(3).map(r=>r.ms).sort((a,b)=>a-b),[42,43,44,45,46,47,48,49,50]);
});
