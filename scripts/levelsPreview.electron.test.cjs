const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
app.setPath('userData', fs.mkdtempSync(path.join(app.getPath('temp'), 'cs-levels-')));

app.whenReady().then(async () => {
  const bundle = await require('esbuild').build({
    bundle: true, jsx: 'automatic', write: false, outfile: 'preview.js', format: 'iife',
    define: { 'import.meta.url': 'location.href', 'import.meta.env.DEV': 'false', 'process.env.NODE_ENV': '"production"' },
    stdin: { resolveDir: process.cwd(), loader: 'tsx', contents: `
      import { createRoot } from 'react-dom/client';
      import { flushSync } from 'react-dom';
      import { LevelsModal } from './src/components/LevelsModal';
      import { useHarmonyStore as store } from './src/store/useHarmonyStore';
      import { usePostComparison } from './src/components/canvas/postComparison';
      import { renderFrameToCanvas } from './src/utils/frameRenderer';

      const check = (ok, message) => { if (!ok) throw Error(message); };
      const state = store.getState;
      const preview = () => usePostComparison.getState().preview;
      const canvas = document.createElement('canvas');
      canvas.width = 120;
      canvas.height = 80;
      const ctx = canvas.getContext('2d', {willReadFrequently:true});
      function pixels() {
        const layers = state().layers;
        renderFrameToCanvas(canvas, preview()?.(layers) ?? layers, 1, 120, 80, 'transparent', false);
        return [20,45,90].map(x => ctx.getImageData(x,35,1,1).data[0]);
      }
      const draw = (id,x) => ({id,name:id,type:'drawing',visible:true,opacity:1,nodeX:0,nodeY:0,
        frames:{1:[{id,tool:'rectangle',filled:true,size:1,opacity:1,color:'#c04040',
          points:[{x,y:10},{x:x+45,y:60}]}]}});
      const folder = {...draw('folder',0),type:'folder',frames:{}};
      const adjustment = {...draw('adjustment',0),adjustment:true,frames:{},effects:{curveMid:130}};
      const child = {...draw('child',10),parentId:'folder'};
      const root = createRoot(document.body);
      const click = selector => flushSync(() => document.querySelector(selector).click());
      function slide(n) {
        const range = document.querySelector('[aria-label="Contraste"][type=range]');
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(range,String(n));
        flushSync(() => range.dispatchEvent(new Event('input',{bubbles:true})));
      }
      for (const target of [folder, adjustment, draw('drawing',10)]) {
        const layers = target === folder ? [folder,child,draw('b',70)] :
          target === adjustment ? [adjustment,draw('a',10),draw('b',70)] : [target,draw('b',70)];
        const selection = target.id === 'drawing' ? [[{x:0,y:0},{x:32,y:0},{x:32,y:70},{x:0,y:70}]] : null;
        store.setState({layers,currentFrame:1,canvasWidth:120,canvasHeight:80,activeLayerId:target.id,
          selectedLayerIds:target === folder ? ['folder','child'] : [target.id],
          activeSelectionPolys:selection,activeSelectionPoly:selection?.[0] ?? null,isDirty:false});
        const before = state();
        const orig = pixels();
        for (const commit of [false,true]) {
          flushSync(() => {
            state().setLevelsModalOpen(true,'contrast');
            root.render(<LevelsModal/>);
          });
          slide(25);
          const mild = pixels();
          slide(65);
          const after = pixels();
          check(!state().levelsPreview && after[0]>mild[0] && mild[0]>orig[0],target.id+' slider '+[orig,mild,after].join('/'));
          check((after[2]>orig[2]) === (target === adjustment),'clipping');
          check(!selection || after[1] === orig[1],'selection');
          click('[aria-pressed]');
          check(!preview() && String(pixels())===String(orig),'disable');
          click('[aria-pressed]');
          check(String(pixels())===String(after),'restore');
          if (selection) {
            click('.adj-frames input:not([data-live-filter])');
            check(pixels()[1]>orig[1] && preview()(layers)[0].effects.filter.frame===undefined,'all frames');
            click('.adj-frames input:not([data-live-filter])');
            click('[data-live-filter]');
            check(!preview() && state().levelsPreview?.contrast===65,'direct mode');
            click('[data-live-filter]');
            check(!state().levelsPreview && String(pixels())===String(after),'editable mode');
          }
          click('[title="Redefinir controles"]');
          check(!preview() && String(pixels())===String(orig),'reset');
          slide(65);
          if (!commit && target === adjustment) {
            flushSync(() => window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'})));
          } else click(commit ? '.adj-apply' : '.adj-actions button:nth-child(2)');
          check(!preview() && !state().levelsModalOpen && !state().levelsPreview,'cleanup');
          if (commit) {
            check(String(pixels())===String(after) && state().undoStack.length===before.undoStack.length+1,'apply');
          } else {
            check(String(pixels())===String(orig) && state().layers===layers && !state().isDirty &&
              state().undoStack===before.undoStack && state().redoStack===before.redoStack,'cancel');
          }
        }
      }
      root.unmount();
    ` }
  });
  const win = new BrowserWindow({show:false,focusable:false,webPreferences:{offscreen:true,backgroundThrottling:false}});
  await win.loadFile(path.resolve('package.json'));
  await win.webContents.executeJavaScript("document.body.innerHTML='';" + bundle.outputFiles.find(f => f.path.endsWith('.js')).text);
  console.log('Levels preview OK');
  app.exit(0);
}).catch(error => { console.error(error); app.exit(1); });
