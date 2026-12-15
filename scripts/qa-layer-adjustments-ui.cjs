const { app, BrowserWindow } = require('electron');
const { buildSync } = require('esbuild');
const path = require('node:path');

async function check() {
  const {store, open} = qa;
  const state = store.getState;
  const assert = (ok, message) => { if (!ok) throw Error(message); };
  const layer = state().layers.find(l => l.type === 'drawing');
  const initial = {blur:2, curveMid:110, glow:5, glowColor:'#abcdef', dropShadow:true};
  store.setState({layers:[{...layer, effects:initial}], undoStack:[], redoStack:[], isDirty:false});
  const effects = () => state().layers[0].effects;
  const button = name => [...document.querySelectorAll('dialog button')].find(b => b.textContent === name);
  const tick = () => new Promise(r => setTimeout(r, 20));
  function slide(index, value) {
    const input = document.querySelectorAll('dialog input')[index];
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,String(value));
    input.dispatchEvent(new Event('input',{bubbles:true}));
  }
  open(layer.id);
  assert(button('Aplicar').disabled,'unchanged');
  slide(0,8); slide(0,12); slide(1,175);
  await tick();
  assert(!state().isDirty && !state().undoStack.length && effects() === initial,'drag wrote state');
  button('Aplicar').click();
  await tick();
  assert(!document.querySelector('dialog') && state().undoStack.length === 1,'single commit');
  const edited = effects();
  assert(edited.blur === 12 && edited.curveMid === 175 && edited.glow === 5 &&
    edited.dropShadow && edited.glowColor === initial.glowColor,'preserve effects');
  state().undo();
  assert(effects().curveMid === 110 && effects().blur === 2,'undo');
  open(layer.id);
  button('Redefinir').click();
  await tick();
  button('Cancelar').click();
  await tick();
  assert(effects().curveMid === 110 && state().redoStack.length === 1 && !state().undoStack.length,'cancel');
  state().redo();
  assert(effects().curveMid === 175 && effects().blur === 12,'redo');
  open(layer.id);
  button('Redefinir').click();
  await tick();
  button('Aplicar').click();
  await tick();
  assert(effects().curveMid === 128 && effects().blur === 0 && effects().glow === 5,'reset');
  state().undo();
  assert(effects().curveMid === 175 && effects().blur === 12,'undo reset');
  const base={...layer,id:'base'},clip={...layer,id:'clip',clippingMask:true};
  store.setState({layers:[clip,base],activeLayerId:base.id});
  const adjustment=state().addAdjustmentLayer();
  assert(state().layers[0].id===adjustment,'insert above clipping group');
  const before=state().layers;
  state().addStroke({id:'blocked',tool:'brush',points:[{x:0,y:0}]});
  assert(state().layers===before,'blocked paint');
  const top={...layer,id:'top'};
  store.setState({layers:[top,...before],selectedLayerIds:[top.id,base.id]});
  const prior=state().layers;
  state().mergeSelectedLayers();
  assert(state().layers===prior,'blocked merge across adjustment');
  return 'PASS layer adjustments';
}

app.whenReady().then(async () => {
  const code = buildSync({
    stdin:{resolveDir:path.resolve(__dirname,'..'),loader:'tsx',contents:`
      import {createRoot} from 'react-dom/client';
      import {flushSync} from 'react-dom';
      import {LayerAdjustments} from './src/components/LayerAdjustments';
      export {useHarmonyStore as store} from './src/store/useHarmonyStore';
      const root=createRoot(document.body.appendChild(document.createElement('div')));
      export function open(id:string) {
        flushSync(()=>root.render(<LayerAdjustments id={id} close={()=>root.render(null)}/>));
      }
    `},
    loader:{'.css':'empty'}, bundle:true, write:false, platform:'browser', format:'iife',
    globalName:'qa', jsx:'automatic', define:{'process.env.NODE_ENV':'"production"'}
  }).outputFiles[0].text;
  const win = new BrowserWindow({show:false,webPreferences:{backgroundThrottling:false}});
  await win.loadFile(__filename);
  const result = await win.webContents.executeJavaScript(code+'\n('+check+')().catch(e => e.stack)');
  if (result !== 'PASS layer adjustments') throw Error(result);
  console.log(result);
  app.exit(0);
}).catch(e => { console.error(e); app.exit(1); });
