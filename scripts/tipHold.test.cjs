const {test}=require('node:test');
const assert=require('node:assert/strict');
const {harness}=require('./deferredHarness.cjs');

function setup(){
  const h=harness();
  const {createTipHold}=h.load('../src/utils/tipHold.ts',{
    './brushSize':h.load('../src/utils/brushSize.ts')
  });
  const hold=createTipHold();
  let size;
  const start=(value,direction=1)=>{
    size=value;
    hold.start(direction===1?'BracketRight':'BracketLeft',direction,value,(n,prev)=>{
      assert.equal(prev,size);
      size=n;
      return true;
    });
  };
  return {hold,start,advance:h.advance,size:()=>size};
}
test('tip taps keep their steps and keyup cancels acceleration',()=>{
  const t=setup();
  for(const [from,d,to] of [[1,1,3],[20,1,24],[20,-1,18],[500,-1,496],[9999,1,10000]]){
    t.start(from,d);
    t.advance(199);
    t.hold.release({code:d===1?'BracketRight':'BracketLeft'});
    t.advance(2000);
    assert.equal(t.size(),to);
  }
});
test('tip hold accelerates in both directions, clamps and stops on reversal',()=>{
  const t=setup();
  t.start(500);
  t.advance(900);
  assert.ok(t.size()>=3000);
  t.advance(500);
  assert.equal(t.size(),10000);
  t.start(10000,-1);
  t.advance(1000);
  assert.ok(t.size()<700);
  t.start(t.size());
  const now=t.size();
  t.hold.release({code:'BracketLeft'});
  t.advance(250);
  assert.ok(t.size()>now);
  t.hold.stop();
  const stopped=t.size();
  t.advance(500);
  assert.equal(t.size(),stopped);
  t.start(10000,-1);
  t.advance(2000);
  assert.equal(t.size(),1);
});
