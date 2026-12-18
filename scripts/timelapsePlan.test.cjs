const {test}=require('node:test');
const assert=require('node:assert/strict');
const {timelapsePlan}=require('../src/utils/timelapsePlan.ts');
for(const [length,duration] of [[1,1],[2,.1],[30,4],[5000,2],[3,3600]]){
  test(length+' captures in '+duration+'s',()=>{
    const plan=timelapsePlan(length,duration);
    let time=0,previous=1;
    assert.equal(plan.preview(0).index,length-1);
    assert.equal(plan.preview(1).index,length-1);
    for(let i=0;i<plan.count;i++){
      const frame=plan.sample(i);
      assert.ok(frame.span>0 && Math.abs(time-frame.time)<1e-8);
      assert.deepEqual(plan.preview((time+frame.span/2)/duration),frame);
      if(frame.opacity){
        assert.equal(frame.index,0);
        assert.ok(frame.opacity<previous);
        previous=frame.opacity;
      }
      time+=frame.span;
    }
    assert.ok(Math.abs(time-duration)<1e-8);
    if(length>1){
      assert.ok(previous<1);
      assert.equal(plan.preview(.221).index,0);
      assert.ok(plan.preview(1).span>=Math.min(duration*.18,1.5));
    }
  });
}
