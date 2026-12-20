const { app, BrowserWindow } = require('electron');
const { buildSync } = require('esbuild');
const { mkdtempSync } = require('node:fs');
const path = require('node:path');

app.setPath('userData', mkdtempSync(path.join(app.getPath('temp'), 'selection-history-')));

function verify({ store }) {
  const get = store.getState;
  const check = (ok, message) => { if (!ok) throw new Error(message); };
  const a = [{x:0,y:0},{x:40,y:0},{x:20,y:30}];
  const b = a.map(p=>({...p,x:p.x+60}));
  const initial = get();
  initial.setActiveSelectionPoly(a,false,[a]);
  get().setActiveSelectionPoly(a,true,[a,b]);
  get().undo();
  check(get().activeSelectionPolys.length===1 && !get().activeSelectionInverted,'Undo inversion');
  get().undo();
  check(!get().activeSelectionPoly && get().layers===initial.layers && get().isDirty===initial.isDirty,'Undo selection only');
  get().redo();
  get().redo();
  check(get().activeSelectionPolys[1]===b && get().activeSelectionInverted,'Redo contours');
  get().setActiveSelectionPoly(null);
  get().undo();
  check(get().activeSelectionInverted,'Undo deselect');
  const base={...initial.layers[0],id:'base',type:'drawing',parentId:'group',clippingMask:false};
  const clip={...base,id:'top',clippingMask:true};
  store.setState({layers:[clip,base],activeLayerId:'base',selectedLayerIds:['base']});
  get().addLayer();
  check(get().layers[1].clippingMask && get().layers[1].parentId==='group','Inherit clip');
  get().undo();
  check(get().layers.length===2 && get().layers[0]===clip,'Undo insertion');
  get().setActiveLayer('top');
  get().addLayer();
  check(!get().layers[0].clippingMask,'Outside clipping stack');
  return 'PASS selection history and clipping insertion';
}

app.whenReady().then(async () => {
  const source = buildSync({
    stdin: {
      resolveDir: path.resolve(__dirname, '..'),
      contents: "export { useHarmonyStore as store } from './src/store/useHarmonyStore';"
    },
    bundle: true, write: false, format: 'iife', globalName: 'testApi',
    loader: { '.css': 'empty' },
    define: { 'import.meta.url': 'location.href', 'import.meta.env.DEV': 'false' }
  }).outputFiles[0].text;
  const win = new BrowserWindow({ show: false, webPreferences: { backgroundThrottling: false } });
  await win.loadFile(path.join(__dirname, '../package.json'));
  console.log(await win.webContents.executeJavaScript(source + '\n(' + verify + ')(testApi)'));
  app.exit(0);
}).catch(error => {
  console.error(error);
  app.exit(1);
});

