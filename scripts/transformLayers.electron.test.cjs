const { app, BrowserWindow } = require('electron');
const { buildSync } = require('esbuild');
const assert = require('node:assert/strict');
app.setPath('userData', require('fs').mkdtempSync(require('path').join(require('os').tmpdir(), 'cs-transform-')));

function exercise({ createElement, createRoot, flushSync, useStageTransform, useStageShortcuts, useHarmonyStore: store, collectCuts }) {
  const folder = (id, parentId) => ({ id, parentId, type:'folder', collapsed:true, frames:{} });
  const draw = (id, parentId, x, frame=2) => ({
    id, parentId, type:'drawing', holdFrames:true,
    frames:{ [frame]:[{ id, tool:'brush', size:2, points:[{x,y:0},{x:x+20,y:20}] }] }
  });
  const layers = [folder('g'), draw('a','g',0), folder('sub','g'), draw('b','sub',40,1),
    draw('c',null,80), {...draw('locked','g',120),locked:true}, draw('other',null,160)];
  store.setState({ layers, activeLayerId:'g', selectedLayerIds:['g'], currentFrame:2, undoStack:[], redoStack:[] });
  const selection = { transformSavedLassoRef:{current:null}, transformSavedLassoInvertedRef:{current:false},
    selectionPolys:[], lassoPoints:[], selectionOpModeRef:{current:null} };
  let state;
  function Stage() {
    const scene = {...store.getState(), activeSwatch:{id:'ink'}, captureTimelapseStep(){}};
    state = useStageTransform({scene,selection,surfaces:{}});
    useStageShortcuts({scene,selection,transformState:state,gesture:{},feedback:{}});
    return null;
  }
  const root = createRoot(document.createElement('div'));
  flushSync(()=>root.render(createElement(Stage)));
  const key = key => flushSync(()=>window.dispatchEvent(new KeyboardEvent('keydown',{key,ctrlKey:key==='t',cancelable:true})));
  key('t');
  const group = state.transformOrigBounds?.maxX;
  key('ArrowRight');
  key('Escape');
  const cancelled = store.getState().layers === layers && !state.transformActive;
  store.setState({selectedLayerIds:['g','b','c']});
  const cuts = [...collectCuts([[{x:0,y:0},{x:100,y:0},{x:100,y:40}]],false).items.keys()];
  key('t');
  const combined = state.transformOrigBounds?.maxX;
  key('ArrowRight');
  key('Enter');
  const positions = () => store.getState().layers.map(l=>l.frames[2]?.[0]?.points[0].x ?? null);
  const moved = positions(), steps = store.getState().undoStack.length;
  store.getState().undo();
  const restored = positions();
  store.setState({activeLayerId:'a',selectedLayerIds:['a','c']});
  key('t');
  key('ArrowRight');
  key('Enter');
  return { group, cancelled, cuts, combined, moved, steps, restored, multi:positions() };
}

app.whenReady().then(async()=>{
  const source = buildSync({
    stdin:{resolveDir:process.cwd(),contents:`
      export { createElement } from 'react';
      export { createRoot } from 'react-dom/client';
      export { flushSync } from 'react-dom';
      export { useHarmonyStore } from './src/store/useHarmonyStore';
      export { collectCuts } from './src/components/stage/transformCuts';
      export { useStageTransform } from './src/components/stage/useStageTransform';
      export { useStageShortcuts } from './src/components/stage/useStageShortcuts';`},
    bundle:true,write:false,format:'iife',globalName:'api',define:{'import.meta.env.DEV':'false'}
  }).outputFiles[0].text;
  const win = new BrowserWindow({show:false});
  await win.loadURL('about:blank');
  const result = await win.webContents.executeJavaScript('try {'+source+'\n('+exercise+')(api)}catch(e){e.stack}');
  assert.deepEqual(result,{group:60,cancelled:true,cuts:['a','b','c'],combined:100,
    multi:[null,1,null,null,81,120,160],moved:[null,1,null,41,81,120,160],steps:1,restored:[null,0,null,null,80,120,160]});
  console.log('Ctrl+T OK');
  app.exit(0);
}).catch(error=>{ console.error(error); app.exit(1); });
