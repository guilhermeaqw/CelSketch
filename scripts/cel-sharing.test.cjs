const { test } = require('node:test');
const assert = require('node:assert/strict');
const { indexCopies, samePixels } = require('../src/utils/celIdentity.ts');
const { pushHistory } = require('../src/store/historyBudget.ts');

test('archived copies share pixels until an edit, with separate stroke IDs', () => {
  const frame = (id, x) => [{id, tool:'image', imageDataUrl:'@asset:a', points:[{x,y:0}]}];
  const a=frame('a',1), b=frame('b',1), c=frame('c',2);
  indexCopies([a,b,c].map(list=>({frames:{1:list}})));
  assert.ok(samePixels(a,b));
  assert.notEqual(a[0].id,b[0].id);
  assert.ok(!samePixels(a,c));
  assert.ok(!samePixels(a,[...b,{tool:'eraser'}]));
});
test('inserting a layer above unchanged layers does not evict earlier history', () => {
  const layers = Array.from({length:27},(_,id)=>({id,frames:{1:[{imageDataUrl:'x'.repeat(4096)}]}}));
  const before={layers};
  const after={layers:[{id:28,frames:{}},...layers]};
  assert.equal(pushHistory([before],after,4096).length,2);
  assert.equal(pushHistory([before],{layers:[]},4096).length,1);
});

test('borrow only identical viewport pixels and replay the changed tail', () => {
  const {cachedLayer}=require('../src/utils/layerHistoryCache.ts');
  const prior=global.document;
  global.document={createElement:()=>({getContext:()=>({clearRect(){},drawImage(){}})})};
  try {
    const a=[{id:1,tool:'image',imageDataUrl:'@asset:a',points:[]}];
    const b=[{...a[0],id:2}];
    const c=[...b,{id:3,tool:'eraser',points:[]}];
    indexCopies([a,b,c].map(list=>({frames:{1:list}})));
    const cache=new Map(), painted=[];
    const draw=(key,list,epoch=0)=>cachedLayer(cache,key,list,100,100,epoch,6,true,(_,st)=>painted.push(st.id));
    const first=draw('a:1:base@1',a);
    assert.equal(draw('b:1:base@1',b),first);
    assert.notEqual(draw('c:1:base@1',c),first);
    assert.deepEqual(painted,[1,3]);
    draw('d:1:base@2',b);
    draw('e:1:base@1',b,1);
    assert.deepEqual(painted,[1,3,2,2]);
  } finally {global.document=prior}
});

test('editing a borrowed copy replays only the new ink, invalidates on replacement',()=>{
  const {appendCel}=require('../src/store/heldCel.ts');
  const {linkCopy,pixelPrefix}=require('../src/utils/celIdentity.ts');
  const a=[{id:1}],b=[{id:2}];
  linkCopy(a,b);
  const edit=appendCel(b,[{id:3}]);
  const more=appendCel(edit,[{id:4}]);
  assert.ok(pixelPrefix(a,edit));
  assert.ok(pixelPrefix(a,more));
  assert.ok(!samePixels(a,edit));
  assert.ok(!pixelPrefix(a,[{id:5},...edit.slice(1)]));
  assert.ok(!pixelPrefix(edit,more));
});

test('a recycled surface cannot leak into an equivalent layer through an old hint',()=>{
  const {borrowBase}=require('../src/utils/borrowBase.ts');
  const {pixelGroup,linkCopy}=require('../src/utils/celIdentity.ts');
  const a=[{}],b=[{}]; linkCopy(a,b);
  const canvas={getContext:()=>({})};
  const key='owner:1:base@1';
  const cache=new Map([[key,{canvas,strokesRef:a}]]);
  const read=()=>borrowBase(cache,pixelGroup(b),':base@1',()=>true,1);
  assert.equal(read(),canvas);
  assert.equal(read(),canvas);
  cache.set(key,{canvas,strokesRef:[{}]});
  assert.equal(read(),undefined);
  cache.set(key,{canvas,strokesRef:a});
  assert.equal(read(),canvas);
  cache.delete(key);
  assert.equal(read(),undefined);
});

test('reopened hand-drawn cels require equal ink including pressure and nested preset identifiers',()=>{
  const a=[{id:'a',tool:'brush',points:[{x:0,y:3,pressure:.84}],pressureMapping:{seed:10,id:3}}];
  const b=structuredClone(a);
  b[0].id='copy';
  const c=structuredClone(b), d=structuredClone(b), e=structuredClone(b);
  c[0].points[0].pressure=.85;
  d[0].pressureMapping.id=42;
  e[0].pressureMapping.stamp={};
  indexCopies([{frames:{a,b,c,d,e}}]);
  assert.equal(samePixels(a,b),true);
  assert.notEqual(a[0].points,b[0].points);
  for(const other of [c,d,e])assert.equal(samePixels(a,other),false);
});

test('mixed ink and embedded images share identical pixels regardless of the first tool',()=>{
  const source = [{tool:'fill',points:[{x:7,y:2}]},
    {tool:'image',imageDataUrl:'@asset:assets/a.png',points:[]},
    {tool:'eraser',size:32,points:[{x:3,y:1,pressure:.9}]}];
  const copy = source.map((stroke,id)=>({...structuredClone(stroke),id:'copy'+id}));
  source.forEach((s,id)=>s.id='source'+id);
  const changed=structuredClone(copy), edited=structuredClone(copy);
  changed[1].imageDataUrl='@asset:assets/b.png';
  edited[2].size=33;
  const raw=structuredClone(copy);
  raw[1].imageDataUrl='data:image/png;base64,BA==';
  const another=structuredClone(raw);
  indexCopies([{frames:{source,copy,changed,edited,raw,another}}]);
  assert.ok(samePixels(source,copy));
  assert.ok(!samePixels(source,changed));
  assert.ok(!samePixels(source,edited));
  assert.ok(!samePixels(raw,another));
});
