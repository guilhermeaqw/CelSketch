const {test} = require('node:test');
const assert = require('node:assert/strict');
const {registerHooks} = require('node:module');
const hook = registerHooks({
  resolve(spec, context, next) {
    if (spec === '../../utils/canvasRenderer') return next('data:text/javascript,export function renderStroke(ctx,s){ctx.drawn.push(s)}', context);
    if (['./infiniteView','./visualStroke','./brushColor','./brushTips','./variableRibbon','../../utils/brushGeometry'].includes(spec)) return next(spec+'.ts',context);
    return next(spec,context);
  }
});
const { touchesProbe, strokesAtProbe } = require('../src/components/canvas/pickCoverage.ts');
const { getEffectiveFrameStrokes } = require('../src/utils/frameIndex.ts');
hook.deregister();

const dot = (x,y,extra={}) => ({tool:'brush',size:2,points:[{x,y}],...extra});
const identity = {a:1,b:0,c:0,d:1,e:0,f:0};

test('repeated picks skip distant cels including single strokes and dense buckets',()=>{
  let reads=0;
  const layers=Array.from({length:1000},(_,i)=>Array.from({length:[1,8,63,64][i%4]},
    ()=>({...dot(110,110),get tool(){reads++;return 'brush'}})));
  for(const strokes of layers) assert.deepEqual(strokesAtProbe(strokes,identity),[]);
  assert.ok(reads>0);
  reads=0;
  for(const strokes of layers) assert.deepEqual(strokesAtProbe(strokes,{...identity,e:-5}),[]);
  assert.equal(reads,0);
  for(const strokes of layers) compare(strokes,{...identity,e:-110,f:-110});
});

test('cel rejection keeps unknown footprints, duplicates and transformed contacts',()=>{
  const fill=dot(500,500,{tool:'fill'});
  const invalid=dot(NaN,500);
  const far=dot(600,500);
  const mixed=[fill,far,invalid,far,fill];
  compare(mixed,identity);
  assert.deepEqual(strokesAtProbe(mixed,identity),[fill,invalid,fill]);
  for(const count of [1,12,63,64,100]){
    const strokes=[dot(47,0,{tool:'eraser'}),...Array(count-1).fill(far)];
    for(const m of [identity,{...identity,a:-1,e:7},{a:0,b:-1,c:1,d:0,e:0,f:7},
      {...identity,c:-1.2,f:-500},{...identity,d:0},{...identity,e:NaN}]) compare(strokes,m);
  }
});

function compare(strokes, m) {
  const scale = Math.hypot(m.a,m.b);
  const expected = strokes.filter(s => touchesProbe(s,m,scale));
  const actual = strokesAtProbe(strokes,m);
  assert.equal(actual.length, expected.length);
  actual.forEach((stroke,i) => assert.equal(stroke,expected[i]));
}

test('indexed replay matches linear order across transforms and footprint sizes',()=>{
  const strokes = Array.from({length:2500},(_,i)=>{
    const x = (i%50-25)*128, y = (Math.floor(i/50)-25)*128;
    return dot(x,y,{tool:['eraser','pencil','line','brush'][i%4],size:1+i%41,
      points:[{x,y},{x:x+i%331,y:y-i%125}]});
  });
  for(let i=0;i<120;i++){
    const scale=[0.01,0.2,1,1.5,8][i%5];
    const a=Math.cos(i)*scale,b=Math.sin(i)*scale;
    compare(strokes,{a,b,c:-b,d:a,e:i*41-2300,f:i*19-1300});
  }
  compare(strokes,{a:-1,b:0,c:.2,d:1,e:0,f:0});
  compare(strokes,{a:0,b:0,c:0,d:0,e:0,f:0});
});

test('edge contacts, unknown footprints, duplicate references and erasers stay in paint order',()=>{
  const brush=dot(-40,0);
  const far=Array.from({length:100},(_,i)=>dot(9000+i,9000));
  const special=[{tool:'fill'},{points:[]},{shapeRotationRad:1},{pressureMapping:{stamp:{}}},
    {mirroredStampWidth:0},{extraPolys:[[]]},{points:[{x:9000,y:9000},{x:30000,y:9000}]}];
  const expected=[brush,...special.map(s=>dot(9000,9000,s)),brush,dot(47,0,{tool:'eraser'})];
  assert.deepEqual(strokesAtProbe([...far,...expected,dot(47.01,0)],identity),expected);
  compare([...far,...Array(150).fill(brush)],identity);
});

test('held frames reuse the index, edits and undo select their own strokes',()=>{
  let reads=0;
  const far=Array.from({length:10000},(_,i)=>({...dot(2000+i,0),get tool(){reads++;return 'brush'}}));
  const layer={holdFrames:true,frames:{1:[...far,dot(0,0)]}};
  const pick=(layer,n)=>strokesAtProbe(getEffectiveFrameStrokes(layer,n),identity);
  assert.equal(pick(layer,1).length,1);
  assert.ok(reads>=far.length);
  reads=0;
  assert.equal(pick(layer,9).length,1);
  assert.equal(reads,0);
  assert.deepEqual(pick({...layer,frames:{1:far}},9),[]);
  reads=0;
  assert.equal(pick(layer,1).length,1);
  assert.equal(reads,0);
});
