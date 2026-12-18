const { app, BrowserWindow } = require('electron');
const { buildSync } = require('esbuild');
const path = require('node:path');

function bundle(entry, name) {
  return buildSync({
    entryPoints: [path.resolve(__dirname, '../src/utils', entry)],
    bundle: true, write: false, globalName: name, format: 'iife',
    define: { 'import.meta.url': '"https://localhost/"' }
  }).outputFiles[0].text;
}

async function verify(code) {
  const workerUrl = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }));
  const Native = window.Worker;
  let stopped = 0;
  let controller;
  window.Worker = class extends Native {
    constructor() { super(workerUrl); }
    postMessage(...args) {
      super.postMessage(...args);
      controller?.abort();
    }
    terminate() { stopped++; super.terminate(); }
  };
  const src = document.createElement('canvas');
  src.width = 256;
  src.height = 4;
  const ctx = src.getContext('2d', { willReadFrequently: true });
  const row = ctx.createImageData(256, 4);
  for (let i = 0; i < 1024; i++) row.data.set([i%256, 110, 202, [0,64,128,255][i>>8]], i*4);
  ctx.putImageData(row, 0, 0);
  const cut = { x: 2, y: 0, w: 254, h: 4,
    polys: [[{x:10,y:0},{x:200,y:0},{x:200,y:4},{x:10,y:4}]] };
  const adj = { blackPoint: 12, whitePoint: 242, gamma: 1.6, brightness: 8, contrast: -7 };
  const lut = levels.buildLevelsLut(adj);
  const ref = document.createElement('canvas');
  levels.applyLevelsToCanvas(src, ref, adj);
  for (const inverted of [false,true]) {
    const baseline = document.createElement('canvas');
    baseline.width = 254;
    baseline.height = 4;
    const clip = baseline.getContext('2d');
    if (inverted) clip.rect(-2,0,256,4);
    clip.rect(8,0,190,4);
    clip.clip('evenodd');
    clip.drawImage(ref,-2,0);
    const png = new Image();
    png.src = baseline.toDataURL();
    await png.decode();
    const decoded = document.createElement('canvas').getContext('2d');
    decoded.drawImage(png,0,0);
    const expected = decoded.getImageData(0,0,254,4).data;
    const img = new Image();
    img.src = await client.levelsAsync(src,lut,new AbortController().signal,{...cut,inverted});
    await img.decode();
    const out = document.createElement('canvas').getContext('2d');
    out.drawImage(img,0,0);
    out.getImageData(0,0,254,4).data.forEach((v,i) => {
      const x = (i>>2)%254+2;
      const wanted = ((x>=10 && x<200) !== inverted) ? expected[i] : 0;
      if (v !== wanted) throw Error([i,v,wanted].join('/'));
    });
  }
  controller = new AbortController();
  try {
    await client.levelsAsync(src,lut,controller.signal,cut);
    throw Error('Expected cancellation');
  } catch (error) {
    if (error.name !== 'AbortError') throw error;
  }
  if (stopped !== 3) throw Error('Worker leak');
  URL.revokeObjectURL(workerUrl);
}

app.whenReady().then(async () => {
  const win = new BrowserWindow({show:false});
  await win.loadURL('about:blank');
  await win.webContents.executeJavaScript([
    bundle('levelsUtils.ts','levels'), bundle('levelsAsync.ts','client'),
    '(' + verify + ')(' + JSON.stringify(bundle('levels.worker.ts','worker')) + ')'
  ].join('\n'));
  console.log('Levels worker OK');
  app.exit(0);
}).catch(error => { console.error(error); app.exit(1); });
