const {test} = require('node:test');
const assert = require('node:assert/strict');
const {registerHooks} = require('node:module');
const hook = registerHooks({
  resolve(spec, context, next) {
    if (spec === '../../utils/canvasRenderer') return next('data:text/javascript,export function renderStroke(ctx,s){ctx.drawn.push(s)}', context);
    if (['./visualStroke','./brushColor','./brushTips','./variableRibbon','../../utils/brushGeometry'].includes(spec)) return next(spec+'.ts',context);
    return next(spec,context);
  }
});
const {viewportLayer} = require('../src/components/canvas/infiniteView.ts');
const {visibleRuns} = require('../src/components/canvas/visualStroke.ts');
hook.deregister();

function layer(e=0) {
  const matrix={a:1,b:0,c:0,d:1,e,f:0,translate(){return this},rotate(){return this},scale(){return this}};
  return viewportLayer(matrix,100,100,{x:0,y:0,rotation:0,scale:1});
}
function context(){
  return {canvas:{width:100,height:100},drawn:[],save(){},restore(){},setTransform(){}};
}
test('warm replay avoids rescanning 10000 points before rendering',()=>{
  let reads=0;
  const stroke={tool:'brush',size:1,points:Array.from({length:10000},(_,i)=>({get x(){reads++;return i%100},y:50}))};
  const ctx=context();
  layer().paintCommitted(ctx,stroke);
  reads=0;
  layer(2).paintCommitted(ctx,stroke);
  assert.equal(ctx.drawn.length,2);
  assert.equal(reads,0);
  layer(200).paintCommitted(ctx,stroke);
  assert.equal(ctx.drawn.length,2);
});
test('committed clipping matches draft at and beyond threshold in all directions',()=>{
  for(const axis of ['x','y']) for(const sign of [-1,1]) for(const span of [16384,16385]){
    const stroke={tool:'eraser',size:2,points:[{x:10,y:10},{x:10,y:10,[axis]:10+sign*span}]};
    const ctx=context(), view=layer();
    view.paint(ctx,stroke);
    view.paintCommitted(ctx,stroke);
    assert.deepEqual(ctx.drawn[1],ctx.drawn[0]);
    assert.equal(ctx.drawn[1]===stroke,span===16384);
  }
});
test('rotated reflected clipping preserves pressure and timing at reduced scale',()=>{
  let reads=0;
  const matrix=new Proxy({a:0,b:1,c:1,d:0,e:0,f:0},{get(m,k){reads++;return m[k]}});
  const points=Array.from({length:10001},(_,i)=>({x:4,y:i-50,pressure:i/10000,elapsedMs:i}));
  const [run]=visibleRuns(points,matrix,100,100,0,.25);
  assert.equal(reads,6);
  assert.deepEqual(run[0],{x:1,y:0,pressure:.005,elapsedMs:50});
  assert.deepEqual(run.at(-1),{x:1,y:25,pressure:.015,elapsedMs:150});
});

test('offscreen batches follow pan, retain stamps, mixed tools and partial groups',()=>{
  const strokes=Array.from({length:130},()=>({tool:'brush',points:[{x:-500,y:50}],size:2}));
  strokes[32]={...strokes[32],tool:'eraser',points:[{x:20,y:10}]};
  strokes[64]={...strokes[64],tool:'image'};
  strokes[96]={...strokes[96],size:80,pressureMapping:{stamp:true}};
  const skip=layer().offscreenBlocks(strokes,100,100);
  assert.deepEqual([0,1,32,64,96,128].map(skip),[32,0,0,0,0,0]);
  assert.equal(layer(550).offscreenBlocks(strokes,100,100)(0),0);
});

test('append preserves measured blocks and undo branches never share a new tail',()=>{
  const {appendCel}=require('../src/store/heldCel.ts');
  let reads=0;
  const outside=()=>({get tool(){reads++;return 'brush'},size:2,points:[{x:-500,y:20}]});
  const base=Array.from({length:159},outside);
  const skip=strokes=>layer().offscreenBlocks(strokes,100,100);
  const initial=skip(base);
  assert.equal(initial(0),32);
  assert.equal(initial(128),0);
  const first=appendCel(base,[outside()]);
  reads=0;
  const next=skip(first);
  assert.equal(next(0),32);
  assert.equal(reads,0);
  assert.equal(next(128),32);
  const sibling=appendCel(base,[{tool:'eraser',size:2,points:[{x:50,y:10}]}]);
  assert.equal(skip(sibling)(128),0);
  assert.equal(skip(first)(128),32);
  assert.equal(skip(base)(128),0);
});

// Optional microbenchmark: CS_BENCH_BLOCKS=1 node --test scripts/infiniteView.test.cjs
if (process.env.CS_BENCH_BLOCKS==='1') test('compare cold and incremental viewport indexes',()=>{
  const {appendCel}=require('../src/store/heldCel.ts');
  const seed=Array.from({length:32000},(_,i)=>({tool:'brush',size:1,points:[{x:i*4,y:20}]}));
  function measure(append){
    let strokes=seed.slice(), ms=0;
    const view=layer();
    const counts=[];
    for(let j=0;j<120;j++){
      const t=performance.now();
      const skip=view.offscreenBlocks(strokes,100,100);
      let skipped=0;
      for(let i=0;i<strokes.length;i+=32) skipped+=skip(i);
      ms+=performance.now()-t;
      counts.push(skipped);
      strokes=append(strokes,[{tool:'eraser',size:2,points:[{x:50,y:10}]}]);
    }
    return {ms,counts};
  }
  const cold=(base,added)=>base.concat(added);
  measure(cold);
  measure(appendCel);
  for(let n=0;n<3;n++){
    const a=measure(cold),b=measure(appendCel);
    assert.deepEqual(b.counts,a.counts);
    console.log('viewport batch ms', {cold:a.ms,incremental:b.ms});
  }
});
