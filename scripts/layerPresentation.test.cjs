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
