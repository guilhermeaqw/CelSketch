// From CelSketch: electron scripts/qa-zoom42.cjs (uses existing renderer and preload).
const { app, BrowserWindow, ipcMain } = require('electron');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const renderer = process.env.QA_RENDERER_ROOT || root;
const textured = process.argv.includes('--graphite');
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'celsketch-zoom42-'));
app.setPath('userData', profile);
app.commandLine.appendSwitch('force-device-scale-factor', '1');
console.log('QA artifacts:', profile);

// Only the desktop shell is simulated. Keep the editor, tools and rendering intact.
for (const [channel, result] of Object.entries({
  'file:getLaunchFile': null, 'file:listRecoveries': [], 'file:checkRecovery': { exists: false },
  'app:getInfo': { version: require('../package.json').version, installMode: 'installed',
    platform: process.platform, editorOpen: false },
  'launcher:takeAction': null, 'launcher:getPrefs': { autoLaunchIfUpToDate: false },
  'updater:check': { updateAvailable: false }, 'updater:getLastCheck': null,
  'window:setDirty': null, 'system:listFonts': ['Segoe UI', 'Arial'],
  'ref:setBoardState': { ok: true }, 'ref:getBoardState': null, 'file:autoSave': { ok: true }
})) ipcMain.handle(channel, () => result);

const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(read, label) {
  const deadline = Date.now() + 8500;
  do {
    const result = await read();
    if (result) return result;
    await pause(50);
  } while (Date.now() < deadline);
  throw Error('Timeout: ' + label);
}

// One clean renderer per target. Limits include event dispatch and two frames after release.
app.on('window-all-closed', () => {});
const batchLimit = 30000;
const count = textured ? 10 : 30, steps = 32, span = 360;
const report = [];
let active;
function save() {
  fs.writeFileSync(path.join(profile, 'baseline.json'), JSON.stringify(report, null, 2));
}
function limited(ms, label, task) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(Error(label + ' timeout ' + ms + 'ms')), ms);
  });
  return Promise.race([timeout, task()]).finally(() => clearTimeout(timer));
}
function stop(win) {
  if (!win || win.isDestroyed()) return;
  if (!win.webContents.isDestroyed()) win.webContents.forcefullyCrashRenderer();
  win.destroy();
}
async function scenario(target) {
  const win = active = new BrowserWindow({width:1280,height:800,useContentSize:true,show:false,
    webPreferences:{partition:'zoom42-'+target,backgroundThrottling:false,
      preload:path.join(root,'dist-electron/preload.js'),contextIsolation:true,nodeIntegration:false,sandbox:true}});
  const wc = win.webContents;
  const js = code => wc.executeJavaScript(code);
  const result = {textured,targetPercent:target, batchLimit, count, steps, span, strokeMs:[], moves:[]};
  report.push(result);
  const click = selector => until(() => js(`(() => {
    const el=document.querySelector(${JSON.stringify(selector)});
    if(!el || el.disabled)return false;
    el.click();return true;
  })()`),selector);
  const read = () => js(`(() => {
    const c=document.querySelector('[data-drawing-canvas]');
    const m=document.querySelector('.stage-status')?.textContent.match(/Zoom:\\s*([\\d.e+-]+)%/);
    if(!c || !m || !document.querySelector('.scene-title')?.textContent.includes('Tela infinita'))return null;
    const r=c.getBoundingClientRect(),x=Math.round(r.left+r.width/2),y=Math.round(r.top+r.height/2);
    return document.elementFromPoint(x,y)===c ? {x,y,pct:Number(m[1])} : null;
  })()`);
  async function run(){
    win.showInactive();
    await win.loadFile(path.join(renderer,'dist','index.html'));
    if(textured){
      await js("localStorage.setItem('celsketch_user_prefs',JSON.stringify({activeBrushPreset:'sketch_graphite',brushSize:18}))");
      await win.loadFile(path.join(renderer,'dist','index.html'));
    }
    await click('[data-welcome-new]');
    await click('[data-new-project-infinite]');
    await click('[data-new-project-create]');
    const {x,y,pct}=await until(read,'infinite editor');
    result.bundle=await js("document.querySelector('script[src]').src.split('/').pop()");
    // Use the app's wheel listener. The HUD is in percent, not a scale factor.
    const delta=100*Math.log(pct/target)/Math.log(1.1);
    await js(`document.querySelector('[data-drawing-canvas]').dispatchEvent(new WheelEvent('wheel',
      {clientX:${x},clientY:${y},deltaY:${delta},bubbles:true,cancelable:true}))`);
    await until(async()=> {
      result.actualPercent=(await read())?.pct;
      return Math.abs(result.actualPercent/target-1)<0.02;
    },'zoom '+target+'%');
    await pause(300);
    await js(`(()=>{
      const c=document.querySelector('[data-drawing-canvas]');
      window.qaZoom={downs:0,ups:0,moves:0};
      c.addEventListener('pointerdown',()=>qaZoom.downs++,true);
      c.addEventListener('pointermove',e=>{
        if(e.buttons&1){ qaZoom.moves++; window.qaMoved?.(true); }
      },true);
      c.addEventListener('pointerup',()=>qaZoom.ups++,true);
    })()`);
    const start=performance.now();
    try {
      await limited(batchLimit,'batch',async()=>{
        for(let k=0;k<count;k++){
          await js(`window.qaDone=new Promise(resolve=>{
            window.addEventListener('pointerup',()=>requestAnimationFrame(()=>requestAnimationFrame(()=>
              resolve({...qaZoom,dirty:!!document.querySelector('[aria-label="Alterações não salvas"]')}))),
              {once:true,capture:true});
          });void 0`);
          const send=(type,i)=>wc.sendInputEvent({type,button:'left',clickCount:1,
            x:x-span/2+Math.round(i*span/steps),y:y-80+(k%21)*8+Math.round(4*Math.sin(i*Math.PI/steps)),
            modifiers:type==='mouseUp'?[]:['leftButtonDown']});
          const t=performance.now();
          send('mouseDown',0);
          // Wait for delivery so Chromium cannot coalesce a stroke into one move.
          for(let i=1;i<=steps;i++){
            await js('window.qaMove=new Promise(resolve=>window.qaMoved=resolve);void 0');
            send('mouseMove',i);
            await js('window.qaMove');
          }
          send('mouseUp',steps);
          const info=await js('window.qaDone');
          const elapsed=Math.round(performance.now()-t);
          const moves=info.moves-result.moves.reduce((a,b)=>a+b,0);
          assert(info.downs===k+1 && info.ups===k+1 && moves===steps && info.dirty,JSON.stringify(info));
          result.strokeMs.push(elapsed);
          result.moves.push(moves);
          console.log(target+'%',k+1,elapsed+'ms',moves+' moves');
        }
      });
    }finally{
      result.batchMs=Math.round(performance.now()-start);
    }
    const t=performance.now();
    await js(`document.querySelector('[data-drawing-canvas]').dispatchEvent(new WheelEvent('wheel',
      {clientX:${x},clientY:${y},deltaY:${100*Math.log(target/100)/Math.log(1.1)},bubbles:true,cancelable:true}))`);
    await until(async()=>Math.abs((await read())?.pct-100)<1,'zoom in');
    result.zoomInMs=Math.round(performance.now()-t);
    assert(result.batchMs<=batchLimit,'Over budget');
    if(textured && !process.env.QA_RENDERER_ROOT) assert(result.batchMs<10000,'Graphite stalled');

  }
  try {
    await limited(39000,'case',run);
    result.status='PASS';
    win.destroy();
  }catch(error){
    result.status='FAIL';
    result.error=String(error);
    stop(win);
  }finally{
    console.log(JSON.stringify(result));
    save();
  }
}
setTimeout(()=>{console.error('Global timeout 90s');save();stop(active);app.exit(2)},90000);
app.whenReady().then(async()=>{
  for(const target of [0.01,0.001])await scenario(target);
  app.exit(report.some(r=>r.status!=='PASS')?1:0);
}).catch(e=>{console.error(e);app.exit(2)});
