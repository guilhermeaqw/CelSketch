const {test}=require('node:test');
const assert=require('node:assert/strict');
const {harness}=require('./deferredHarness.cjs');
for(const tool of ['brush','eraser'])test(tool+' viewport consumes only new dabs and resets after zoom',()=>{
  const h=harness();
  const spacing=h.load('../src/utils/dabSpacing.ts',{'./brushGeometry':{MAX_SEGMENT_DABS:4096}});
  const actual=[], expected=[];
  let max=0, clears=0;
  const {viewportDabs}=h.load('../src/utils/viewportDabs.ts',{
    './dabSpacing':spacing,'./liveHoldback':h.load('../src/utils/liveHoldback.ts'),
    './liveBrush':{
      canRenderLiveIncremental:()=>true, liveIncrementalUsesScratch:()=>false,
      renderLiveStrokeIncremental(_,s,state){
        max=Math.max(max,s.points.length);
        spacing.stepDabsIncremental(s.points,3.1,state,p=>actual.push(p));
      }
    }
  });
  const target={canvas:{width:800,height:600},save(){},restore(){},setTransform(){},clearRect(){clears++;}};
  const view={key:'a',matrix:{a:.5,b:0}};
  const points=[],stroke={points,tool,size:18,preset:'air_soft'};
  for(let i=0;i<10000;i++){
    points.push({x:200+140*Math.sin(i*.04),y:200+140*Math.cos(i*.04),pressure:.6+.3*Math.sin(i*.02)});
    if(i>=5)assert.ok(viewportDabs(target,stroke,view,()=>null,'a'));
  }
  spacing.stepDabsIncremental(points,3.1,spacing.createLiveDabState(),p=>expected.push(p));
  assert.deepEqual(actual,expected);
  assert.equal(clears,1);
  assert.equal(max,6);
  view.key='b';
  actual.length=0;
  viewportDabs(target,stroke,view,()=>null,'a');
  assert.equal(clears,2);
  assert.deepEqual(actual,expected);
});
