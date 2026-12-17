const { app, BrowserWindow } = require('electron');
const { buildSync } = require('esbuild');
const path = require('node:path');
app.setPath('userData', process.env.CELSKETCH_TEST_PROFILE);

function verify(store, projectData, addPostLayer, postOpacity, editPostLayer) {
  const get = store.getState;
  const check = (ok, message) => { if (!ok) throw Error(message); };
  const drawing = {id:'ink', type:'drawing', visible:true, frames:{1:[]}, opacity:1};
  get().loadProjectData({layers:[drawing], width:32, height:32, totalFrames:8}, null);
  get().setPostProcess({enabled:true, vignette:55});
  const id = addPostLayer();
  const top = () => get().layers[0];
  check(!get().postProcess.enabled && top().postProcess.vignette === 55, 'conversion');
  get().undo();
  check(get().postProcess.enabled && top().id === 'ink', 'undo conversion');
  get().redo();
  check(!get().postProcess.enabled && top().id === id, 'redo conversion');
  const gesture = {};
  const depth = get().undoStack.length;
  for (let i=1;i<=20;i++) postOpacity(id, i/100, gesture);
  check(get().undoStack.length === depth+1, 'one step per drag');
  postOpacity(id);
  get().setCurrentFrame(6);
  postOpacity(id,.85);
  check(top().keyframes[6].opacity === .85 && top().keyframes[1].opacity === .2, 'independent keys');
  postOpacity(id);
  check(!top().keyframes[6], 'remove key');
  get().undo();
  editPostLayer(id, l=>({...l,postProcess:{...l.postProcess,vignette:35}}));
  const saved = JSON.parse(JSON.stringify(projectData(get())));
  get().loadProjectData(saved, null);
  check(get().activeLayerId === 'ink', 'open on the drawing beneath the post layer');
  check(top().keyframes[6].opacity === .85 && top().postProcess.vignette === 35, 'reopen');
  check(!get().postProcess.enabled && get().layers.length===2, 'no duplicated pass');
}

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false });
  await win.loadFile(path.resolve('index.html'));
  const source = buildSync({
    stdin: { resolveDir: process.cwd(), contents: `
      import { useHarmonyStore } from './src/store/useHarmonyStore';
      import { projectData } from './src/store/projectData';
      import { addPostLayer, postOpacity, editPostLayer } from './src/store/postLayers';
      export const run = () => (${verify})(useHarmonyStore, projectData, addPostLayer, postOpacity, editPostLayer);
    ` },
    bundle: true, write: false, globalName: 'postHistory', define: { 'process.env.NODE_ENV': '"production"' }
  }).outputFiles[0].text;
  await win.webContents.executeJavaScript(source + '\npostHistory.run()');
  console.log('PASS post layer history');
  app.exit(0);
}).catch(error => { console.error(error); app.exit(1); });
