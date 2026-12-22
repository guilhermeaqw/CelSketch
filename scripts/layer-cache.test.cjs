const {test} = require('node:test');
const assert = require('node:assert/strict');
const {cachedLayer} = require('../src/utils/layerHistoryCache.ts');
test('a stack over budget keeps hot cels, refreshes changed images and bounds storage',()=>{
  const prev=global.document;
  global.document={createElement:()=>({getContext:()=>({clearRect(){},drawImage(){}})})};
  try{
    const cache=new Map();
    const layers=Array.from({length:13},()=>[{}]);
    let painted=0;
    function draw(n,epoch=0){
      painted=0;
      for(let i=0;i<n;i++){
        cachedLayer(cache,String(i),layers[i],1920,1080,epoch,12,i===n-1,()=>painted++);
        assert.ok(cache.size<=12);
      }
      return painted;
    }
    assert.equal(draw(12),12);
    assert.equal(draw(12),0);
    draw(13);
    assert.ok(draw(13)<=3);
    layers[12]=[...layers[12],{}];
    assert.ok(draw(13)<=4);
    assert.equal(draw(13,1),14);
  } finally{global.document=prev}
});

const {LiveComposition}=require('../src/components/canvas/liveComposition.ts');
test('live bands retain only unchanged media and respect active solo, clipping and undo',()=>{
  const prev=global.document;
  function create(){
    const canvas={width:700,height:400,addEventListener(){}};
    const ctx={canvas,getTransform:()=>({a:1,b:0,c:0,d:1,e:0,f:0}),
      resetTransform(){},setTransform(){},save(){},restore(){},clearRect(){canvas.keys=[]},
      drawImage(other){canvas.keys.push(...other.keys)}};
    canvas.getContext=()=>ctx;
    return canvas;
  }
  global.document={createElement:create};
  try{
    const comp=new LiveComposition();
    const out=create().getContext();
    const layer=id=>({id,type:'drawing'});
    let stack=['a','b','c','d'].map(layer);
    const render=(active=stack.at(-1).id, isolated=false, paper)=>{
      const calls=[];
      out.clearRect();
      comp.draw(out,stack,active,true,false,[],(ctx,start,end)=>{
        for(let i=start;i<end;i++){
          calls.push(i);
          if(!stack.at(-1).solo || i===stack.length-1)ctx.canvas.keys.push(stack[i].id);
        }
      },isolated,paper);
      assert.deepEqual(out.canvas.keys,stack.at(-1).solo?[stack.at(-1).id]:stack.map(l=>l.id));
      return calls;
    };
    assert.deepEqual(render(),[0,1,2,3]);
    stack[3]={...stack[3],frames:{1:[]}};
    stack=stack.slice();
    assert.deepEqual(render(),[3]);
    stack=[...stack,layer('e')];
    assert.deepEqual(render(),[3,4]);
    stack=[...stack.slice(0,-1),{...layer('e'),solo:true}];
    render();
    stack=[...stack.slice(0,-1),layer('e')];
    render();
    stack=[...stack.slice(0,-1),{...layer('e'),clippingMask:true}];
    render();
    stack=stack.slice(0,-1);
    render();
    // Picking a layer changes the split without mutating the stack.
    stack=['a','b','c','d','e','f','g'].map(layer);
    for(const id of ['d','f','c','a','g','e'])render(id);
    stack=['a','b','c','d','e','f','g'].map(layer);
    stack[2].clippingMask=stack[3].clippingMask=true;
    render('g');
    assert.deepEqual(render('g'),[6]);
    for(const id of ['b','c','d']){
      render(id);
      const calls=render(id);
      for(const i of [1,2,3])assert.ok(calls.includes(i),'must not split the live clip group');
    }
    stack=['a','b','c','adjust','e','f','g'].map(layer);
    stack[3].adjustment=true;
    render('g');
    assert.deepEqual(render('g'),[3,4,5,6]);
    stack=stack.map((l,i)=>i===1?{...l,opacity:.5}:l);
    assert.deepEqual(render('g'),[0,1,2,3,4,5,6]);
    render('g',true);
    assert.deepEqual(render('g',true),[6]);
    stack=stack.map(l=>l.adjustment?{...l,maskLayerId:'g'}:l);
    render('g',true);
    assert.ok(render('g',true).includes(3));
    const paper={width:924,height:1013};
    stack=['a','b','c','d'].map(layer);
    render('d',false,paper);
    out.getTransform=()=>({a:2,b:0,c:0,d:2,e:200,f:-80});
    out.imageSmoothingQuality='low';
    assert.deepEqual(render('d',false,paper),[3]);
    stack=stack.map((l,i)=>i===1?{...l,frames:{1:[{}]}}:l);
    assert.deepEqual(render('d',false,paper),[0,1,2,3]);
    assert.deepEqual(render('d',false,{...paper,width:1200}),[0,1,2,3]);
    assert.deepEqual(render('d'),[0,1,2,3]);
    comp.clear();
  } finally{global.document=prev}
});

test('thumbnail only borrows a matching resident cel without holding evicted pixels',()=>{
  const {exposeStageBitmaps,thumbnailSource}=require('../src/utils/layerHistoryCache.ts');
  const cache=new Map(), detach=exposeStageBitmaps(cache);
  const strokes=[{tool:'brush'}], canvas={width:32,height:32,getContext:()=>({})};
  const entry={canvas,width:32,height:32,strokesRef:strokes};
  const read=(s=strokes)=>thumbnailSource('a',1,s,32,32);
  cache.set('a:1:base',entry);
  assert.equal(read(),canvas);
  assert.equal(read([...strokes]),undefined);
  cache.clear();
  assert.equal(read(),undefined);
  cache.set('a:1:base',entry);
  detach();
  assert.equal(read(),undefined);
});

test('dense band releases only cold base surfaces accessed during composition',()=>{
  const {trimComposedBases}=require('../src/utils/layerHistoryCache.ts');
  const cache=new Map();
  for(const [key,lastUse,reused,checkpoint] of [
    ['cold:base',3,false,false],['active:base',3,true,false],['onion:next',3,false,false],
    ['old:base',1,false,false],['new:base',4,false,false],['undo:base',3,false,true]
  ])cache.set(key,{lastUse,reused,checkpoint,canvas:{width:20,height:20},strokesRef:[]});
  const cold=cache.get('cold:base').canvas;
  trimComposedBases(cache,2,3,1);
  assert.ok(cache.has('cold:base'), 'exact fit survives disclosure and layer picks');
  trimComposedBases(cache,1,3,1);
  assert.equal(cache.size,5);
  assert.equal(cache.has('cold:base'),false);
  assert.equal(cold.width+cold.height,0);
  for(const entry of cache.values())assert.equal(entry.canvas.width,20);
});

test('37 rows with 28 resident images survive the first pick and brush stroke', () => {
  const {bitmapAccessTick, trimComposedBases} = require('../src/utils/layerHistoryCache.ts');
  const previous = global.document;
  global.document = {createElement: () => ({getContext: () => ({clearRect(){}, drawImage(){}})})};
  try {
    const cache = new Map();
    const rows = Array.from({length:37}, (_, i) => i % 4 === 3 ? null : [{}]);
    const capacity = 31;
    let paints = 0;
    function render(active) {
      const before = bitmapAccessTick(cache);
      rows.forEach((marks, i) => {
        if (marks) cachedLayer(cache, i + ':base', marks, 843, 958, 0, capacity, i === active, () => paints++);
      });
      trimComposedBases(cache, before, bitmapAccessTick(cache), capacity);
      assert.ok(cache.size <= capacity);
    }
    render(-1);
    assert.equal(paints,28);
    render(12);
    assert.equal(paints,28);
    rows[12] = [...rows[12], {}];
    render(12);
    assert.equal(paints,29);
  } finally { global.document = previous; }
});

test('a dense pass keeps the active base even when it spans several cache generations', () => {
  const {bitmapAccessTick,trimComposedBases} = require('../src/utils/layerHistoryCache.ts');
  const previous = global.document;
  global.document = {createElement: () => ({getContext: () => ({clearRect(){},drawImage(){}})})};
  try {
    for (const capacity of [1, 3, 12]) {
      const cache = new Map();
      const active = 'picked:1:base';
      const marks = Array.from({length:40}, () => ({}));
      let repaints = 0;
      function draw(key, strokes, epoch=0) {
        cachedLayer(cache, key, strokes, 1920, 1080, epoch, capacity, key === active,
          () => { if (key === active) repaints++; }, active);
        assert.ok(cache.size <= capacity);
      }
      draw(active, marks);
      const start = bitmapAccessTick(cache);
      for (let i=0; i<533; i++) draw(i+':base', [{}]);
      trimComposedBases(cache, start, bitmapAccessTick(cache), capacity);
      repaints = 0;
      draw(active, [...marks, {}]);
      assert.equal(repaints, capacity === 1 ? 41 : 1);
      repaints = 0;
      draw(active, marks, 1);
      assert.equal(repaints,40);
    }
  } finally { global.document = previous; }
});

test('over budget, prefer replaying a short mark to a long path or many strokes', () => {
  const {bitmapAccessTick,trimComposedBases} = require('../src/utils/layerHistoryCache.ts');
  const previous = global.document;
  global.document = {createElement: () => ({getContext: () => ({clearRect(){}})})};
  try {
    const cache = new Map();
    const layers = [[{}],[{points:Array(500)}],[{},{}],[{}],[{}]];
    layers.forEach((marks,i) => cachedLayer(cache,i+':base',marks,1920,1080,0,3,false,()=>{}));
    trimComposedBases(cache,0,bitmapAccessTick(cache),3);
    assert.deepEqual([...cache.keys()], ['1:base','2:base']);
  } finally { global.document = previous; }
});

test('brush samples do not age other expensive images out of the cache', () => {
  const previous = global.document;
  global.document = {createElement: () => ({getContext: () => ({clearRect(){}})})};
  try {
    const cache = new Map();
    const draw = (key, marks) => cachedLayer(cache, key, marks, 64, 64, 0, 3, false, () => {}, 'active');
    const active = [{}], cheap = [{}];
    draw('complex', [{},{}]);
    draw('cheap', cheap);
    draw('cheap', cheap);
    for (let i=0; i<500; i++) draw('active',active);
    draw('next',[{}]);
    assert.ok(cache.has('complex'));
    assert.ok(cache.has('active'));
    assert.ok(!cache.has('cheap'));
    for (let i=0; i<70; i++) draw(String(i),[{}]);
    assert.ok(!cache.has('complex'));
  } finally { global.document = previous; }
});

test('history releases obsolete checkpoints and preserves usable undo prefixes', () => {
  const prev = global.document;
  global.document = {createElement: () => ({getContext: () => ({clearRect(){}, drawImage(){}})})};
  try {
    const original = Array.from({length: 20}, () => ({}));
    for (const replacement of [[], original.slice(0, 5), Array.from({length: 15}, () => ({}))]) {
      const cache = new Map();
      function render(strokes) {
        const painted = [];
        cachedLayer(cache, 'cel', strokes, 640, 480, 0, 4, true, (_, s) => painted.push(s));
        return painted;
      }
      render(original);
      const checkpoint = cache.get('cel:history');
      assert.deepEqual(render(original.slice(0, 14)), original.slice(12, 14));
      assert.equal(cache.get('cel:history'), checkpoint);
      assert.deepEqual(render(replacement), replacement);
      assert.equal(cache.has('cel:history'), false);
      assert.equal(checkpoint.canvas.width, 0);
      assert.equal(checkpoint.canvas.height, 0);
      assert.equal(cache.get('cel').strokesRef, replacement);
    }
  } finally { global.document = prev }
});

test('a live clip group displaces old expensive bases after the stack changes',()=>{
  const previous=global.document;
  global.document={createElement:()=>({getContext:()=>({clearRect(){},drawImage(){}})})};
  try {
    const cache=new Map();
    let paints=0;
    const rows=Array.from({length:8},(_,i)=>i<4?[{},{}]:[{}]);
    function draw(i){
      cachedLayer(cache,i+':base',rows[i],2184,1920,0,4,false,()=>paints++,'4:base');
    }
    for(let i=0;i<4;i++) draw(i);
    for(let i=0;i<5;i++) [4,5,6,7].forEach(draw);
    paints=0;
    [4,5,6,7].forEach(draw);
    assert.equal(paints,0);
    assert.equal(cache.size,4);
  } finally {global.document=previous}
});
