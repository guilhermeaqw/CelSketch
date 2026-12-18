const {test}=require('node:test');
const assert=require('node:assert/strict');
const meters=require('../src/utils/stageMeter.ts');
test('live timings separate nested operations and clear after sampling',()=>{
  let time=0;
  const meter=meters.createMeter(()=>time);
  const finish=meter.begin('Cena');
  time=1;
  const compose=meter.begin('Composição');
  for(const cost of [2,3]){
    const brush=meter.begin('Pincel');
    time+=cost;
    brush();
  }
  time+=4;
  compose();
  finish();
  assert.equal(meter.inScene,false);
  assert.deepEqual(meter.take(),[
    {step:'Pincel',count:2,total:5,peak:3},
    {step:'Composição',count:1,total:4,peak:4},
    {step:'Cena',count:1,total:1,peak:1}
  ]);
  assert.deepEqual(meter.take(),[]);
});
test('closing the monitor disables measurement',()=>{
  const a=meters.observeStage(),b=meters.observeStage();
  a.stop();
  assert.ok(meters.stageMeter);
  b.stop();
  assert.equal(meters.stageMeter,undefined);
});
