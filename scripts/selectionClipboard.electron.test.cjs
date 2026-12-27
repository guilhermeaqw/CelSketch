const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const profile = fs.mkdtempSync(path.join(app.getPath('temp'), 'cs-selection-'));
app.setPath('userData', profile);

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false });
  const page = path.join(profile, 'test.html');
  fs.writeFileSync(page, '<body></body>');
  await win.loadFile(page);
  win.webContents.debugger.attach('1.3');
  await win.webContents.debugger.sendCommand('Emulation.setFocusEmulationEnabled',{enabled:true});
  // Install a private clipboard before loading any editor code.
  await win.webContents.executeJavaScript(`
    Object.defineProperty(navigator, 'clipboard', { value: {
      items: [], reads: 0, writes: 0,
      async write(items) { this.writes++; this.items = items; },
      async read() { this.reads++; return this.items; }
    } });
    true;
  `);
  const bundle = await require('esbuild').build({
    bundle: true, loader:{".css":"empty"}, write: false, globalName: 'testSelection', jsx: 'automatic',
    define: { 'process.env.NODE_ENV': '"production"', 'import.meta.url': 'location.href' },
    stdin: { resolveDir: process.cwd(), loader: 'tsx', contents: `
      import { createRoot } from 'react-dom/client';
      import { flushSync } from 'react-dom';
      import { useStageShortcuts } from './src/components/stage/useStageShortcuts';
      import { useHarmonyStore as store } from './src/store/useHarmonyStore';
      import { OpacityValue } from './src/components/OpacityValue';
      import { copyLayer, watchCopies, pasteLayer } from './src/components/editorClipboard';
      const check = (ok, message) => { if (!ok) throw Error(message); };
      export async function run() {
        const state = store.getState;
        state().createNewScene('Source', 640, 480, 24);
        const stop = watchCopies();
        const clip = navigator.clipboard;
        const layer = { id: 'paper', type: 'drawing', frames: {}, background: true };
        const selectionPolys = [[{x:2,y:3},{x:12,y:3},{x:2,y:11}]];
        let cuts = 0;
        function Stage() {
          useStageShortcuts({
            scene: {...state(), layers:[layer], activeLayerId:layer.id, activeSwatch:{id:'black'}},
            selection:{lassoClosed:true, selectionPolys, cutSelection:()=>cuts++},
            gesture:{}, feedback:{}, transformState:{}
          });
          return null;
        }
        const root = createRoot(document.body.appendChild(document.createElement('div')));
        flushSync(()=>root.render(<Stage/>));
        const key = (key, target=window) => target.dispatchEvent(new KeyboardEvent('keydown',
          {key, ctrlKey:true, bubbles:true, cancelable:true}));
        const input = document.body.appendChild(document.createElement('input'));
        check(key('c', input) && !clip.writes, 'Text input intercepted');
        check(!key('c') && clip.writes===1 && !cuts, 'Ctrl+C did not write once');
        const [stroke] = state().clipboardStrokes;
        const blob = await clip.items[0].getType('image/png');
        const bitmap = await createImageBitmap(blob);
        check(blob.type==='image/png' && bitmap.width===10 && bitmap.height===8, 'Invalid PNG crop');
        const ctx = document.createElement('canvas').getContext('2d');
        ctx.drawImage(bitmap,0,0);
        check(ctx.getImageData(1,1,1,1).data[3]===255 &&
          ctx.getImageData(9,7,1,1).data[3]===0, 'Lost selection transparency');
        const pasted = () => state().layers.find(l=>l.id===state().activeLayerId).frames[state().currentFrame][0];
        await pasteLayer();
        check(!clip.reads && pasted().imageX===2 && pasted().imageY===3, 'Local paste lost origin');
        let denied = false;
        clip.write = async () => { denied = true; throw Error('Denied'); };
        key('x');
        await pasteLayer();
        const cut = state().clipboardStrokes[0];
        check(denied && cuts===1 && cut!==stroke && pasted().imageDataUrl===stroke.imageDataUrl,
          'Denied write blocked cut or paste');
        clip.write = undefined;
        key('c');
        check(state().clipboardStrokes[0]!==cut && state().clipboardStrokes[0].imageDataUrl===stroke.imageDataUrl,
          'Missing API blocked copy');
        root.unmount();
        state().createNewScene('Destination', 800, 600, 24);
        window.dispatchEvent(new Event('blur'));
        await pasteLayer();
        check(clip.reads===1 && pasted().imageDataUrl===stroke.imageDataUrl, 'External paste failed');
        const src=state().activeSceneId;
        const ink={...state().layers[0],id:'ink',name:'ink',opacity:0.42,maskLayerId:'mask',
          frames:{5:[{id:'stroke',tool:'brush',points:[{x:500,y:400}]}]}};
        const mask={...ink,id:'mask',visible:false,paintMask:true,maskLayerId:undefined};
        store.setState({layers:[mask,ink],activeLayerId:'ink',selectedLayerIds:['ink'],currentFrame:5});
        copyLayer();
        window.dispatchEvent(new Event('blur'));
        state().createNewScene('Small',128,128,24);
        const base=state().layers;
        await pasteLayer();
        const pastedLayer=state().layers.find(l=>l.id===state().activeLayerId);
        const linked=state().layers.find(l=>l.id===pastedLayer.maskLayerId);
        check(clip.reads===1 && pastedLayer.opacity===0.42 && pastedLayer.id!=='ink','Lost native layer');
        check(linked?.paintMask && linked.id!=='mask' && !linked.visible,'Mask not copied');
        check(pastedLayer.frames[1][0].points[0].x===64 && linked.frames[1][0].points[0].x===64,'Placement');
        check(pastedLayer.frames[5][0].id!=='stroke','Lost original frame');
        state().undo();
        check(state().layers.length===base.length,'Undo both');
        state().redo();
        check(state().layers.length===base.length+2,'Redo both');
        await pasteLayer(true);
        check(new Set(state().layers.map(l=>l.id)).size===base.length+4,'Repeated paste');
        store.setState({selectedLayerIds:[pastedLayer.id,state().activeLayerId]});
        const host=document.createElement('div');
        document.body.append(host);
        const panel=createRoot(host);
        flushSync(()=>panel.render(<OpacityValue label="Opacity" mixed value={0.42} commit={v=>state().setSelectedLayersOpacity(v)}/>));
        const field=host.querySelector('input');
        const type=(value,key)=>{
          flushSync(()=>field.focus());
          Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(field,value);
          flushSync(()=>field.dispatchEvent(new Event('input',{bubbles:true})));
          field.dispatchEvent(new KeyboardEvent('keydown',{key,bubbles:true}));
        };
        type('15','Escape');
        check(state().layers.find(l=>l.id===pastedLayer.id).opacity===0.42,'Cancel opacity');
        type('71','Enter');
        check(state().layers.filter(l=>state().selectedLayerIds.includes(l.id)).every(l=>l.opacity===0.71),'Type opacity');
        state().undo();
        check(state().layers.find(l=>l.id===pastedLayer.id).opacity===0.42,'Undo opacity');
        panel.unmount();
        state().switchSceneTab(src);
        check(state().layers.length===2 && state().layers[1].frames[5][0].points[0].x===500,'Source changed');
        stop();
      }
    ` }
  });
  await win.webContents.executeJavaScript(bundle.outputFiles[0].text + '\ntestSelection.run()');
  console.log('Selection PNG copy, internal paste and cross-project paste OK');
  app.exit(0);
}).catch(error => { console.error(error); app.exit(1); });
