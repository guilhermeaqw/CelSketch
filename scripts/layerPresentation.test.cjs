const {test} = require('node:test');
const assert = require('node:assert/strict');
const {artworkLayers,toggleDisclosure} = require('../src/store/layerPresentation.ts');

test('folder state persists independently of paint identity and undo',()=>{
  const original = [{type:'folder',id:'f'}, {type:'drawing',id:'d',parentId:'f',frames:{}}];
  const closed = toggleDisclosure(original,'f');
  assert.equal(artworkLayers(closed),original);
  assert.equal(closed[1],original[1]);
  assert.equal(original[0].collapsed,undefined);
  const saved = JSON.parse(JSON.stringify(closed));
  assert.equal(saved[0].collapsed,true);
  assert.equal(artworkLayers(saved),saved);
  const edited = [closed[0],{...closed[1],visible:false}];
  assert.equal(artworkLayers(edited),edited);
  assert.equal(artworkLayers(toggleDisclosure(edited,'f')),edited);
  assert.equal(artworkLayers(closed),original);
  assert.equal(toggleDisclosure(closed,'d'),closed);
  let repeated=closed;
  for(let i=0;i<1000;i++) repeated=toggleDisclosure(repeated,'f');
  assert.equal(artworkLayers(repeated),original);
});

test('timeline hides nested descendants even when children precede folders',()=>{
  const fs=require('node:fs');
  const ts=require('typescript');
  const source=fs.readFileSync('src/components/timeline/useTimelineRows.ts','utf8');
  const {outputText}=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}});
  const model={};
  let layers=[
    {type:'drawing',id:'inside',parentId:'nested'},
    {type:'folder',id:'nested',parentId:'outer',collapsed:true},
    {type:'folder',id:'outer',collapsed:true},
    {type:'drawing',id:'outside'}
  ];
  const hooks={useMemo:fn=>fn(),usePanelLayers:()=>layers,layerClips:()=>({})};
  new Function('exports','require',outputText)(model,()=>hooks);
  const ids=()=>model.useTimelineRows().visibleRows.map(l=>l.id);
  assert.deepEqual(ids(),['outer','outside']);
  layers=toggleDisclosure(layers,'outer');
  assert.deepEqual(ids(),['nested','outer','outside']);
  layers=toggleDisclosure(layers,'nested');
  assert.deepEqual(ids(),['inside','nested','outer','outside']);
});

test('folder disclosure preserves animation warmup, editing invalidates it', () => {
  const ts = require('typescript');
  const source = require('node:fs').readFileSync('src/components/stage/useStageWarmup.ts', 'utf8');
  const {outputText} = ts.transpileModule(source, {compilerOptions:{module:ts.ModuleKind.CommonJS}});
  const model = {};
  const scheduled = [];
  let prev;
  const hooks = {
    artworkLayers,
    schedulePlaybackWarmup: (_, scene) => scheduled.push(scene.layers),
    useEffect(fn, deps) {
      if (!prev || deps.some((value, i) => !Object.is(prev[i], value))) fn();
      prev = deps;
    }
  };
  new Function('exports','require',outputText)(model, () => hooks);
  const original = [{type:'folder',id:'f'}, {type:'drawing',id:'d'}];
  const scene = {layers:original, animationWorkspace:true, graphics:{playbackCache:true}, totalFrames:8};
  const run = () => model.useStageWarmup({scene, gesture:{}, transformState:{}, studyView:{}, surfaces:{}});
  run();
  scene.layers = toggleDisclosure(original,'f');
  run();
  assert.equal(scheduled.length, 1);
  scene.layers = [scene.layers[0], {...scene.layers[1], visible:false}];
  run();
  assert.equal(scheduled.length, 2);
  assert.equal(scheduled[1], scene.layers);
});

function revealAPI() {
  const ts = require('typescript');
  const source = require('node:fs').readFileSync('src/components/layerReveal.ts', 'utf8');
  const {outputText} = ts.transpileModule(source, {compilerOptions:{
    module:ts.ModuleKind.CommonJS, target:ts.ScriptTarget.ES2022
  }});
  const api = {};
  new Function('exports','require','CSS',outputText)(api, () => ({toggleDisclosure}), {escape: id => id});
  return api;
}

test('D pick opens just the ancestor path and leaves paint identity intact', () => {
  const {expandPickedPath} = revealAPI();
  const folder = (id, parentId) => ({id, type:'folder', collapsed:true, parentId});
  const layers = [folder('other'), folder('outer'), folder('inner','outer'),
    {id:'picked', type:'drawing', parentId:'inner'}];
  const next = expandPickedPath(layers, 'picked');
  assert.equal(next[0], layers[0]);
  assert.equal(next[1].collapsed, false);
  assert.equal(next[2].collapsed, false);
  assert.equal(next[3], layers[3]);
  assert.equal(artworkLayers(next), layers);
  assert.equal(expandPickedPath(next, 'picked'), next);
  assert.equal(expandPickedPath(next, 'gone'), next);
  const cycle = [folder('a','b'), folder('b','a')];
  assert.ok(expandPickedPath(cycle, 'a').every(l => !l.collapsed));
});

test('D pick reveals offscreen rows without moving the canvas or jumping visible rows', () => {
  const {revealRow} = revealAPI();
  let top = 800;
  const row = {getBoundingClientRect: () => ({top, bottom:top+26})};
  const list = {scrollTop:0, clientHeight:200, clientTop:0,
    getBoundingClientRect: () => ({top:100}), querySelector: () => row};
  assert.equal(revealRow(list,'target'), row);
  assert.equal(list.scrollTop,526);
  top = 125;
  revealRow(list,'target');
  assert.equal(list.scrollTop,526);
  top = 40;
  revealRow(list,'target');
  assert.equal(list.scrollTop,466);
  let syncs = 0;
  const timeline = {rows:Array.from({length:502},(_,i)=>({id:String(i)})),
    rulerHeight:18, hidden:false, sync: () => syncs++};
  list.querySelector = () => null;
  assert.equal(revealRow(list,'501',timeline),undefined);
  assert.equal(list.scrollTop,502*26-182);
  list.querySelector = () => row;
  assert.equal(revealRow(list,'501',timeline),row);
  assert.equal(syncs,1);
});

test('blank insertion reuses only pixels and respects clipping boundaries',()=>{
  const {blankInsertion,pixelRevision}=require('../src/store/layerPresentation.ts');
  const blank={id:'new'}, base={id:'base'}, old=[base];
  const next=blankInsertion(old,[blank,base],blank);
  assert.equal(pixelRevision(old),pixelRevision(next));
  assert.equal(artworkLayers(next),next);
  assert.notEqual(pixelRevision([...next]),pixelRevision(next));
  const clipped=[{id:'clip',clippingMask:true},base];
  const changed=blankInsertion(clipped,[clipped[0],blank,base],blank);
  assert.notEqual(pixelRevision(changed),pixelRevision(clipped));
});
