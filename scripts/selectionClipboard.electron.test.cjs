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
    bundle: true, write: false, globalName: 'testSelection', jsx: 'automatic',
    define: { 'process.env.NODE_ENV': '"production"', 'import.meta.url': 'location.href' },
    stdin: { resolveDir: process.cwd(), loader: 'tsx', contents: `
      import { createRoot } from 'react-dom/client';
      import { flushSync } from 'react-dom';
      import { useStageShortcuts } from './src/components/stage/useStageShortcuts';
      import { useHarmonyStore as store } from './src/store/useHarmonyStore';
      import { watchCopies, pasteLayer } from './src/components/editorClipboard';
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
        stop();
      }
    ` }
  });
  await win.webContents.executeJavaScript(bundle.outputFiles[0].text + '\ntestSelection.run()');
  console.log('Selection PNG copy, internal paste and cross-project paste OK');
  app.exit(0);
}).catch(error => { console.error(error); app.exit(1); });
