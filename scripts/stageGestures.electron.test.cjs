// node_modules/.bin/electron scripts/stageGestures.electron.test.cjs
// Exercise the packaged renderer and preload as-is, never the application main process.
const {app, BrowserWindow, ipcMain} = require('electron');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const profile = process.env.CELSKETCH_TEST_PROFILE || fs.mkdtempSync(path.join(os.tmpdir(), 'cs-stage-'));
for (const key of ['userData', 'sessionData']) app.setPath(key, profile);
app.commandLine.appendSwitch('force-device-scale-factor', '1');
app.commandLine.appendSwitch('disable-renderer-backgrounding');
const {version} = require('../package.json');
for (const [channel, value] of Object.entries({
  'file:getLaunchFile':null, 'file:listRecoveries':[], 'file:checkRecovery':{exists:false},
  'app:getInfo':{version,installMode:'installed',platform:process.platform,editorOpen:false},
  'launcher:takeAction':null, 'launcher:getPrefs':{autoLaunchIfUpToDate:false},
  'updater:check':{updateAvailable:false,currentVersion:version,latestVersion:version},
  'updater:getLastCheck':null, 'window:setDirty':null, 'system:listFonts':['Segoe UI','Arial'],
  'ref:setBoardState':{ok:true}, 'ref:getBoardState':null, 'file:autoSave':{ok:true}
})) ipcMain.handle(channel, () => value);

async function prepare() {
  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
  async function waitFor(selector) {
    for (let i=0; i<120; i++) {
      const el = document.querySelector(selector);
      if (el && !el.disabled) return el;
      await sleep(50);
    }
    throw Error('Missing '+selector+' '+document.body.innerText.slice(0,200));
  }
  for (const selector of ['[data-welcome-new]', '[data-new-project-category=illustration]',
    '[data-new-project-fixed]', '[data-new-project-create]']) (await waitFor(selector)).click();
  await waitFor('.panel-layers .layer-entry');
  const c = await waitFor('[data-drawing-canvas]');
  // Pressure bands below sample fixed screen coordinates at the original 55% scale.
  document.body.dispatchEvent(new KeyboardEvent('keydown',{key:'5',code:'Digit5',bubbles:true,cancelable:true}));
  await new Promise(requestAnimationFrame);
  await sleep(500);
  const rect = c.getBoundingClientRect();
  const x = Math.round(rect.left+rect.width/2), y = Math.round(rect.top+rect.height/2);
  if (document.elementFromPoint(x,y)!==c || rect.width<320 || rect.height<240)
    throw Error('Canvas not accessible: '+document.elementFromPoint(x,y)?.outerHTML.slice(0,180));
  const events = [];
  for (const type of ['pointerdown','pointerup','gotpointercapture','lostpointercapture'])
    c.addEventListener(type, e => events.push([type,e.pointerId,e.pointerType,e.isTrusted]));
  const snapshots = new Map();
  window.stageQA = {
    events, c,
    instantStroke() {
      for(let i=0;i<=12;i++){
        c.dispatchEvent(new PointerEvent(i===0?'pointerdown':i===12?'pointerup':'pointermove',{
          bubbles:true, pointerId:93, pointerType:'pen', isPrimary:true,
          button:i===0||i===12?0:-1, buttons:i===12?0:1, pressure:i===12?0:.8,
          clientX:x-120+i*20,clientY:y+70
        }));
      }
    },
    cancel(id) {
      c.dispatchEvent(new PointerEvent('pointercancel',{bubbles:true,pointerId:id ?? events.findLast(e=>e[0]==='pointerdown')[1],pointerType:'pen'}));
    },
    history(redo) {
      window.dispatchEvent(new KeyboardEvent('keydown',{key:'z',code:'KeyZ',ctrlKey:true,shiftKey:redo,bubbles:true,cancelable:true}));
    },
    async sample(save, compare) {
      for (let i=0;i<3;i++) await new Promise(requestAnimationFrame);
      const ctx = c.getContext('2d');
      // Limit exact RGBA comparisons to the gesture area, excluding the page border.
      const scaleX=c.width/rect.width, scaleY=c.height/rect.height;
      const cx=Math.round((x-rect.left)*scaleX), cy=Math.round((y-rect.top)*scaleY);
      const rx=Math.round(205*scaleX), ry=Math.round(115*scaleY);
      const data=new Uint32Array(ctx.getImageData(cx-rx,cy-ry,2*rx,2*ry).data.buffer);
      if (save) snapshots.set(save,data);
      const ref=snapshots.get(compare);
      if (!ref || ref.length!==data.length) throw Error('Invalid reference '+compare);
      let diff=0, thin=0, thick=0;
      for(let i=0;i<data.length;i++) if (ref[i]!==data[i]) {
        diff++;
        const dx=(i%(2*rx)-rx)/scaleX;
        const dy=(Math.floor(i/(2*rx))-ry)/scaleY;
        if(Math.abs(dy)<35 && dx>=-100 && dx<-60) thin++;
        if(Math.abs(dy)<35 && dx>=60 && dx<100) thick++;
      }
      return {diff,thin,thick};
    }
  };
  return {x,y};
}

async function run() {
  const win = new BrowserWindow({width:1700,height:1000,useContentSize:true,show:false,
    webPreferences:{offscreen:true,backgroundThrottling:false,sandbox:true,contextIsolation:true,
      nodeIntegration:false,preload:path.join(root,'dist-electron/preload.js')}});
  const wc = win.webContents;
  wc.session.setPermissionRequestHandler((_wc,_permission,reply)=>reply(false));
  wc.session.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*']},(_details,reply)=>reply({cancel:true}));
  wc.on('render-process-gone',(_,d)=>fail(Error(d.reason)));
  const js = code => wc.executeJavaScript(code);
  await win.loadFile(path.join(root,'dist/index.html'));
  const {x,y} = await js('('+prepare.toString()+')()');
  wc.debugger.attach();
  const send = (type,dx,dy,force=0,pointerType='pen') => wc.debugger.sendCommand('Input.dispatchMouseEvent',{
    type,x:x+dx,y:y+dy,button:type==='mouseMoved'?'none':'left',buttons:type==='mouseReleased'?0:1,
    clickCount:type==='mouseMoved'?0:1,force,pointerType
  });
  const sample = (save,ref) => js('stageQA.sample('+JSON.stringify(save)+','+JSON.stringify(ref)+')');
  const same = async (ref,label) => assert.equal((await sample(null,ref)).diff,0,label);
  const history = redo => js('stageQA.history('+redo+')');
  await sample('blank','blank');
  async function stroke(dy,kind) {
    await js('stageQA.events.length=0');
    await send('mousePressed',-150,dy,.18);
    if(kind==='commit') await js('stageQA.cancel(9876)'); // A different pointer cannot abort this stroke.
    for(let dx=-140;dx<=150;dx+=10) await send('mouseMoved',dx,dy,dx < 0 ? .18 : .95);
    const events=await js('stageQA.events');
    const down=events.find(e=>e[0]==='pointerdown');
    assert.ok(down && down[2]==='pen' && down[3] && events.some(e=>e[0]==='gotpointercapture' && e[1]===down[1] && e[3]),JSON.stringify(events));
    if(kind!=='commit') {
      assert.ok((await sample(null,'stroke')).diff>50,kind+' preview missing');
      if(kind==='cancel') await js('stageQA.cancel()');
      if(kind==='blur') await js("window.dispatchEvent(new Event('blur'))");
      if(kind==='lost') {
        await js('stageQA.c.releasePointerCapture('+down[1]+')');
        await send('mouseMoved',155,dy,.95);
        assert.ok(await js("stageQA.events.some(e=>e[0]==='lostpointercapture' && e[3])"),'capture not lost before release');
      }
    }
    await send('mouseReleased',155,dy);
    assert.ok(await js("stageQA.events.some(e=>e[0]==='lostpointercapture' && e[3])"),'capture not released');
  }
  const traces=[];
  ipcMain.on('log:stroke',(_,phase,values,tool,input)=>traces.push({phase,values,tool,input}));
  await stroke(0,'commit');
  assert.equal(traces[0]?.input,'pen');
  assert.equal(traces[0]?.phase,'start');
  assert.equal(traces[1]?.phase,'end');
  assert.equal(traces[0].values[0],traces[1].values[0]);
  assert.ok(traces[1].values[2]>0);
  const ink=await sample('stroke','blank');
  assert.ok(ink.thin>0 && ink.thick>ink.thin*1.5,'pressure '+JSON.stringify(ink));
  for(const kind of ['cancel','lost','blur']) {
    await stroke(75,kind);
    assert.equal(traces.at(-1)?.phase,'cancel',kind);
    await same('stroke',kind+' left pixels');
    await history(false);
    await same('blank',kind+' added history or original gesture had multiple commits');
    await history(true);
    await same('stroke',kind+' redo differs');
  }
  await send('mousePressed',-110,-70,0,'mouse');
  await send('mouseMoved',110,-70,0,'mouse');
  await send('mouseReleased',110,-70,0,'mouse');
  assert.ok((await sample('mouse','stroke')).diff>50,'mouse after cancellation');
  await history(false);
  await same('stroke','mouse undo');
  await history(true);
  await same('mouse','mouse redo');
  await js('stageQA.instantStroke()');
  assert.ok((await sample('instant','mouse')).diff>50,'same-task pen gesture lost');
  await history(false);
  await same('mouse','same-task undo');
  wc.debugger.detach();
  return {ok:true,ink,checks:['pressure','foreign pointer','capture','pointercancel','lostpointercapture','blur','mouse','undo','redo']};
}
function fail(error) { console.error(error); app.exit(1); }
setTimeout(()=>fail(Error('CanvasStage gesture timeout')),45000);
app.whenReady().then(run).then(result=>{
  if(process.env.CELSKETCH_TEST_REPORT) fs.writeFileSync(process.env.CELSKETCH_TEST_REPORT,JSON.stringify(result));
  console.log(JSON.stringify(result));
  app.exit(0);
}).catch(fail);
