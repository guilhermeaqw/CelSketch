// From CelSketch: electron scripts/qa-rec43.cjs (existing build, ffprobe on PATH).
const { app, BrowserWindow, ipcMain } = require('electron');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const out = fs.mkdtempSync(path.join(os.tmpdir(), 'celsketch-rec43-'));
const movie = path.join(out, 'timelapse.mp4');
const seconds = 2.4;
const strokes = 6;
const report = { ok:false, seconds, strokes, stage:'startup' };
app.setPath('userData', path.join(out, 'profile'));
app.commandLine.appendSwitch('force-device-scale-factor', '1');
console.log('QA artifacts:', out);

// Only replace shell services. Capture, IndexedDB, preview and MP4 encoding run in the editor.
for (const [channel, result] of Object.entries({
  'file:getLaunchFile':null, 'file:listRecoveries':[], 'file:checkRecovery':{exists:false},
  'app:getInfo':{version:require('../package.json').version,installMode:'installed',platform:process.platform,editorOpen:false},
  'launcher:takeAction':null, 'launcher:getPrefs':{autoLaunchIfUpToDate:false},
  'updater:check':{updateAvailable:false}, 'updater:getLastCheck':null,
  'window:setDirty':null, 'system:listFonts':['Segoe UI','Arial'],
  'ref:setBoardState':{ok:true}, 'ref:getBoardState':null, 'file:autoSave':{ok:true}
})) ipcMain.handle(channel, () => result);

ipcMain.handle('file:saveBinaryFile', (_event, {defaultName,extensions,bytes}) => {
  assert.match(defaultName, /_timelapse\.mp4$/i);
  assert.deepEqual(extensions, ['mp4']);
  fs.writeFileSync(movie, bytes, {flag:'wx'});
  report.bytes = bytes.byteLength;
  return {canceled:false,filePath:movie};
});

function verifyMovie() {
  assert.equal(fs.statSync(movie).size, report.bytes);
  assert.ok(report.bytes > 1024, 'Empty or undersized MP4');
  assert.equal(fs.readFileSync(movie).toString('ascii',4,8), 'ftyp');
  const data = JSON.parse(execFileSync('ffprobe', [
    '-v','error','-select_streams','v:0','-count_frames','-show_entries',
    'format=duration,size:stream=codec_name,nb_read_frames,width,height,duration','-of','json',movie
  ], {encoding:'utf8',timeout:20000,windowsHide:true}));
  report.probe = data;
  const video = data.streams[0];
  assert.equal(video.codec_name, 'h264');
  assert.equal(Number(data.format.size), report.bytes);
  assert.equal(Number(video.nb_read_frames), report.frames);
  assert.deepEqual([video.width,video.height], report.preview);
  for (const duration of [video.duration,data.format.duration]) {
    assert.ok(Math.abs(Number(duration)-seconds) <= 0.05, 'Expected '+seconds+'s, got '+duration+'s');
  }
}

const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
async function run() {
  const win = new BrowserWindow({width:1280,height:800,useContentSize:true,show:false,
    webPreferences:{preload:path.join(root,'dist-electron/preload.js'),backgroundThrottling:false,
      contextIsolation:true,nodeIntegration:false,sandbox:true}});
  const wc = win.webContents;
  const js = code => wc.executeJavaScript(code);
  const studio = 'dialog.rec-studio[open]';
  async function until(stage, read, timeout=12000) {
    report.stage = stage;
    const end = Date.now()+timeout;
    do {
      const result = await read();
      if (result) return result;
      const error = await js("document.querySelector('dialog.rec-studio [role=alert]')?.textContent");
      if (error) throw Error(error);
      await delay(60);
    } while (Date.now()<end);
    throw Error('Timeout: '+stage);
  }
  const click = (selector, label='') => until(label || selector, () => js(`(() => {
    const el = [...document.querySelectorAll(${JSON.stringify(selector)})].find(e =>
      e.getClientRects().length && !e.matches(':disabled') &&
      (!${JSON.stringify(label)} || e.textContent.trim()===${JSON.stringify(label)}));
    if (!el) return false;
    el.click();
    return true;
  })()`));
  const input = (selector,value) => js(`(() => {
    const el = document.querySelector(${JSON.stringify(selector)});
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,${JSON.stringify(value)});
    el.dispatchEvent(new Event('input',{bubbles:true}));
  })()`);
  win.showInactive();
  await win.loadFile(path.join(root,'dist','index.html'));
  report.bundle = await js("document.querySelector('script[src]').src.split('/').pop()");
  await click('[data-welcome-new]');
  await click('[data-new-project-fixed]');
  await input('[data-new-project-width]', '960');
  await input('[data-new-project-height]', '540');
  await click('[data-new-project-create]');
  await click(".scene-actions button[aria-label='Ações da cena']");
  await click('.scene-tools button[data-recording]');
  await click('.rec-actions button','Iniciar gravação');
  const live = '.scene-actions button[data-live]';
  const {x,y} = await until('REC active and drawing canvas ready', () => js(`(() => {
    const c = document.querySelector('[data-drawing-canvas]');
    if (!c || document.querySelector('${live}')?.textContent.trim()!=='REC') return;
    const r=c.getBoundingClientRect(), x=Math.round(r.left+r.width/2), y=Math.round(r.top+r.height/2);
    if (document.elementFromPoint(x,y)===c) return {x,y};
  })()`));
  report.stage = 'drawing';
  for(let k=0;k<strokes;k++){
    const send = (type,i) => wc.sendInputEvent({type,button:'left',clickCount:1,
      modifiers:type==='mouseUp'?[]:['leftButtonDown'],x:x-120+i*15,y:y-60+k*24+Math.round(8*Math.sin(i/3))});
    await js("window.qaUp=new Promise(resolve=>window.addEventListener('pointerup',()=>resolve(true),{once:true,capture:true}));void 0");
    send('mouseDown',0);
    for(let i=1;i<=16;i++){
      await delay(12);
      send('mouseMove',i);
    }
    send('mouseUp',16);
    await js('window.qaUp');
  }
  await click(live,'REC');
  const count = selector => js(`Number(document.querySelector('${selector}')?.textContent.match(/([0-9]+) quadros/)?.[1])`);
  await until('recorded strokes', async () => (await count('.rec-actions strong')) >= strokes);
  await click('.rec-actions button','Ver timelapse');
  report.frames = await until('studio frames', () => count(studio+' header'));
  assert.ok(report.frames >= strokes);
  await click(studio+' button[aria-label="Pausar"]');
  const preview = () => js(`(() => {
    const c = document.querySelector('${studio} canvas');
    if (!c?.getBoundingClientRect().width || c.width!==960 || c.height!==540) return;
    const pixels = c.getContext('2d').getImageData(0,0,c.width,c.height).data;
    // Strokes are centered. Only the watermark should change the bottom right.
    let ink=0, shadow=0;
    for(let i=0;i<pixels.length;i+=4) {
      if(!pixels[i+3]) continue;
      if(pixels[i]<180) ink++;
      if(i>=4*c.width*(c.height-60) && (i/4)%c.width>=c.width-240) shadow+=255-pixels[i];
    }
    if(ink) return {size:[c.width,c.height],shadow};
  })()`);
  await input(studio+' input[type=range]', '1');
  const end = await until('painted preview',preview);
  report.preview = end.size;
  await input(studio+' input[type=number]', String(seconds));
  await input(studio+' input[type=text]', 'QA REC 43');
  const marked = await until('watermark changes preview',async () => {
    const frame = await preview();
    return frame && frame.shadow > end.shadow+1000;
  });
  report.watermark = marked;
  const png = await js(`document.querySelector('${studio} canvas').toDataURL()`);
  fs.writeFileSync(path.join(out,'preview.png'),Buffer.from(png.split(',')[1],'base64'));
  await click(studio+' footer button','Exportar MP4');
  await until('MP4 saved and studio closed',async () =>
    report.bytes && await js(`!document.querySelector('${studio}')`),45000);
  report.stage = 'ffprobe';
  verifyMovie();
  report.stage = 'complete';
  report.ok = true;
}

function finish(error) {
  if(error) report.error = String(error.stack || error);
  fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(report,null,2));
  console.log(JSON.stringify(report,null,2));
  app.exit(report.ok ? 0 : 1);
}
setTimeout(()=>finish(Error('Global timeout')),120000);
app.whenReady().then(run).then(()=>finish(),finish);
