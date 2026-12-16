// From CelSketch: node_modules/.bin/electron scripts/qa-io62.cjs
// Existing renderer/preload, current TypeScript file handlers, private temporary profile.
const {app,BrowserWindow,ipcMain}=require('electron');
const fs=require('node:fs'), path=require('node:path'), os=require('node:os');
const assert=require('node:assert/strict'), zip=require('jszip');
const {setTimeout:wait}=require('node:timers/promises');
const root=path.resolve(__dirname,'..');
const out=fs.mkdtempSync(path.join(os.tmpdir(),'qa-io62-'));
for(const key of ['userData','sessionData']) app.setPath(key,out);
app.commandLine.appendSwitch('force-device-scale-factor','1');
for(const flag of ['disable-renderer-backgrounding','disable-background-timer-throttling','disable-backgrounding-occluded-windows'])app.commandLine.appendSwitch(flag);
const report={out,runs:[]};
console.log(out);
let run,folder,target,start,stage;
const now=()=>performance.now();
const ms=t=>Math.round(now()-t);
// Scope fault injection to the modules under test. Keep the production
// writer, frame flags and atomic publication sequence intact.
const disk = {
  ...fs.promises,
  async writeFile(file, data, options) {
    assert.equal(path.dirname(path.dirname(file)), folder);
    assert.equal(options.flag, 'wx');
    if (run.delay) await wait(run.delay);
    return fs.promises.writeFile(file, data, options);
  },
  async open(file, ...args) {
    assert.equal(path.dirname(file), folder);
    assert.match(path.basename(file), /^\.celsketch-.*\.tmp$/);
    const handle = await fs.promises.open(file, ...args);
    const sync = handle.sync.bind(handle);
    handle.sync = async () => {
      run.syncs++;
      if (run.delay) await wait(run.delay);
      return sync();
    };
    return handle;
  }
};

let editor = null;
function loadFileHandlers() {
  const ts = require('typescript');
  const handlers = new Map();
  const modules = new Map();
  const electron = {
    ipcMain: {
      handle(name, fn) {
        assert(!handlers.has(name), 'Duplicate registration: ' + name);
        handlers.set(name, fn);
      }
    },
    dialog: {
      showOpenDialog: async () => ({ canceled: false, filePaths: [folder] }),
      showSaveDialog: async () => ({ canceled: false, filePath: target })
    }
  };
  function load(id, dir) {
    if (id === 'electron') return electron;
    if (id === 'fs' || id === 'node:fs') return { promises: disk };
    if (!id.startsWith('.')) return require(id);
    const file = path.resolve(dir, id + '.ts');
    if (modules.has(file)) return modules.get(file);
    const { outputText } = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
      fileName: file,
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 }
    });
    const exports = {};
    modules.set(file, exports);
    new Function('exports', 'require', outputText)(exports, name => load(name, path.dirname(file)));
    return exports;
  }
  load('./fileIpc', path.join(root, 'electron')).registerFileIpc({
    editor: () => editor,
    isEditor: event => !!editor && event.sender === editor.webContents,
    closing: () => false,
    takeLaunchFile: () => null,
    recovery: {}
  });
  // Only expose the tested channels. Recovery and startup stay isolated.
  return name => {
    const handler = handlers.get(name);
    assert.equal(typeof handler, 'function', 'Missing production handler: ' + name);
    return handler;
  };
}

const handler = loadFileHandlers();
const saveProject = handler('file:saveProject');
const writeFrame = handler('file:writeFrameToDir');
for (const name of ['file:pickDirectory', 'file:pickSaveTarget', 'file:getNextStepNumber']) {
  const invoke = handler(name);
  ipcMain.handle(name, (event, ...args) => {
    assert.equal(event.sender, editor.webContents);
    if (name === 'file:getNextStepNumber') assert.equal(args[0].dirPath, folder);
    return invoke(event, ...args);
  });
}
ipcMain.handle('file:saveProject',async(e,p)=>{
  assert.equal(e.sender, editor.webContents);
  assert.equal(p.currentPath,target);
  const t=now(),r=await saveProject(e,p);
  assert(!r.canceled,r.error);
  run.saveHandlerMs=ms(t);run.saveToDiskMs=ms(start);
  return r;
});
ipcMain.handle('file:writeFrameToDir',async(e,p)=>{
  assert.equal(e.sender, editor.webContents);
  assert.equal(p.dirPath,folder);
  assert.equal(path.dirname(path.dirname(path.resolve(folder, p.name))), folder);
  assert(/^[^/\\]+\/step_\d+\.jpg$/.test(p.name));
  const t=now(),r=await writeFrame(e,p);
  assert(r.ok,r.error);
  run.frames.push({name:p.name,handlerMs:ms(t),end:now()});
  return r;
});
for(const [k,v] of Object.entries({
 'file:getLaunchFile':null,'file:listRecoveries':[],
 'file:checkRecovery':{exists:false},'app:getInfo':{version:require('../package.json').version,installMode:'installed',platform:process.platform,editorOpen:false},
 'launcher:takeAction':null,'launcher:getPrefs':{autoLaunchIfUpToDate:false},'updater:check':{updateAvailable:false},
 'updater:getLastCheck':null,'window:setDirty':null,'system:listFonts':['Arial'],'ref:setBoardState':{ok:true},
 'ref:getBoardState':null,'file:autoSave':{ok:true},'file:clearRecovery':null
}))ipcMain.handle(k,()=>v);

async function test(delay){
  run={delay,syncs:0,frames:[]};report.runs.push(run);
  folder=path.join(out,String(delay));fs.mkdirSync(folder);
  target=path.join(folder,'qa.celsketch');
  const win=new BrowserWindow({show:false,width:1280,height:800,useContentSize:true,
    webPreferences:{offscreen:true,partition:'persist:qa'+delay,preload:path.join(root,'dist-electron/preload.js'),backgroundThrottling:false,sandbox:true,contextIsolation:true}});
  editor = win;
  const wc=win.webContents,js=s=>wc.executeJavaScript(s);
  async function until(label,fn){
    stage=label;console.log(stage);
    const t=now();
    while(ms(t)<14500){const v=await fn();if(v)return v;await wait(30)}
    throw Error(label+' '+await js('document.body.innerText.slice(0,400)'));
  }
  const click=(sel,label='')=>until(label||sel,()=>js(`(()=>{
    const el=[...document.querySelectorAll('${sel}')].find(e=>e.getClientRects().length&&!e.disabled&&(!'${label}'||e.textContent.trim().startsWith('${label}')));
    if(el){el.click();return true}
  })()`));
  await win.loadFile(path.join(root,'dist/index.html'));
  run.bundle=await js("document.querySelector('script[src]').src.split('/').pop()");
  await click('[data-welcome-new]');await click('[data-new-project-fixed]');
  for(const [dim,val] of [['width',960],['height',540]])await js(`(()=>{
    const e=document.querySelector('[data-new-project-${dim}]');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,'${val}');
    e.dispatchEvent(new Event('input',{bubbles:true}));
  })()`);
  await click('[data-new-project-create]');
  await click('.scene-actions button[data-recording]');
  await click('.rec-actions summary');await click('.rec-actions button','Salvar cópias');
  await until('folder',()=>js("document.querySelector('.rec-actions').innerText.includes('Trocar pasta')"));
  await click('.rec-actions button','Iniciar gravação');
  assert.equal(run.bundle,report.runs[0].bundle);
  const [x,y]=await until('canvas',()=>js(`(()=>{
    const c=document.querySelector('[data-drawing-canvas]');
    if(!c||!document.querySelector('.scene-actions button[data-live]'))return;
    const r=c.getBoundingClientRect();return [Math.round(r.left+r.width/2),Math.round(r.top+r.height/2)]
  })()`));
  wc.debugger.attach();
  const n=8;
  for(let i=0;i<n;i++){
    const mouse=(type,j)=>wc.debugger.sendCommand('Input.dispatchMouseEvent',{type,x:x-80+j*20,y:y-70+i*20,button:'left',buttons:type==='mouseReleased'?0:1,clickCount:1});
    mouse('mousePressed',0);
    for(let j=1;j<=8;j++){mouse('mouseMoved',j);await wait(4)}
    await js("window.qaUp=new Promise(r=>window.addEventListener('pointerup',()=>r(true),{once:true,capture:true}));void 0");
    mouse('mouseReleased',8);
    await js('window.qaUp');
  }
  start=now();run.copiesAtSave=run.frames.length;
  await js("window.dispatchEvent(new KeyboardEvent('keydown',{key:'s',code:'KeyS',ctrlKey:true,bubbles:true,cancelable:true}))");
  await until('save',()=>run.saveToDiskMs);
  await until('copies',()=>run.frames.length>=n);
  run.drainMs=Math.max(0,Math.round(run.frames.at(-1).end-start));
  for(const f of run.frames)delete f.end;
  assert.equal(run.syncs,1);
  const z=await zip.loadAsync(fs.readFileSync(target),{checkCRC32:true});
  const scene=JSON.parse(await z.file('scene.json').async('string'));
  run.strokes=scene.layers.flatMap(l=>Object.values(l.frames||{})).flat().length;
  assert.equal(run.strokes,n);
  run.local=await js(`new Promise((resolve,reject)=>{
    const db=indexedDB.open('celsketch-recordings');
    db.onsuccess=()=>{const r=db.result.transaction('frames').objectStore('frames').getAll();
      r.onsuccess=()=>resolve(Promise.all(r.result.map(async f=>{
        const bytes=await f.blob.arrayBuffer();
        return {size:bytes.byteLength,sha256:Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),x=>x.toString(16).padStart(2,'0')).join('')};
      })));r.onerror=()=>reject(r.error)}
  })`);
  assert.equal(run.local.length,n);
  assert.deepEqual(run.frames.map(f=>{
    const bytes=fs.readFileSync(path.join(folder,f.name));
    assert.equal(bytes.readUInt16BE(),0xffd8);
    return {size:bytes.length,sha256:require('node:crypto').createHash('sha256').update(bytes).digest('hex')};
  }),run.local);
  assert.equal(new Set(run.local.map(f=>f.sha256)).size,n);
  run.verifiedFrames=n;
  win.destroy();
  editor = null;
}
function finish(e){
  if(e)report.error=stage+' '+e.stack;
  fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(report,null,2));
  console.log(JSON.stringify(report,(k,v)=>k==='local'?undefined:v));app.exit(e?1:0);
}
setTimeout(()=>finish(Error('timeout')),45000);
app.on('window-all-closed',()=>{});
app.whenReady().then(async()=>{await test(0);await test(200)}).then(()=>finish(),finish);
