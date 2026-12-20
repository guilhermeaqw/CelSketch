const {app, BrowserWindow} = require('electron');
const {buildSync} = require('esbuild');
const path = require('node:path');
const assert = require('node:assert/strict');

function exercise(cachedLayer, paint) {
  const pen = (x, end=x+15) => ({
    tool:'brush', preset:'sai_pen', size:12, color:'#4280db', opacity:0.5, smoothEdges:true,
    points:[{x,y:50,pressure:1},{x:end,y:50,pressure:1}]
  });
  const erase = x => ({...pen(x), tool:'eraser', preset:undefined});
  for (const count of [0, 12]) {
    const cache = new Map();
    const calls = [];
    const draw = strokes => cachedLayer(cache,'a:1:base',strokes,3840,2160,0,3,true,
      (ctx,s) => { calls.push(s); paint(ctx,s); });
    const base = [...Array.from({length:count},(_,i)=>pen(i<9 ? 20+i*10 : 200+i*10)),pen(220),pen(20,3800),erase(40)];
    const full = [...base, pen(40),erase(3760)];
    const canvas = draw(full);
    const ctx = canvas.getContext('2d');
    const bytes = target => target.getImageData(0,0,3840,128).data;
    const original = bytes(ctx);
    const reference = document.createElement('canvas');
    reference.width = 3840;
    reference.height = 2160;
    const oracle = reference.getContext('2d');
    for (const s of base) paint(oracle,s);
    calls.length = 0;
    draw(base);
    if (calls.length!==(count ? 6 : 3) || calls.some((s,i)=>s!==base[base.length-calls.length+i]))
      throw Error('Expected ordered replay of connected marks, got '+calls.length);
    const expected = bytes(oracle);
    const diff = bytes(ctx).findIndex((v,i)=>v!==expected[i]);
    if (diff!==-1) throw Error('Undo differs from full replay at '+diff);
    draw(full);
    if (bytes(ctx).some((v,i)=>v!==original[i])) throw Error('Redo differs');
    for (const {canvas} of cache.values()) canvas.width = 0;
  }
  return true;
}

app.whenReady().then(async()=>{
  const win = new BrowserWindow({show:false,webPreferences:{partition:'undo-tiles-test'}});
  await win.loadURL('about:blank');
  const code = buildSync({stdin:{resolveDir:path.resolve(__dirname,'..'),contents:`
    import {cachedLayer} from './src/utils/layerHistoryCache.ts';
    import {renderStroke} from './src/utils/strokePainter.ts';
    window.result = (${exercise.toString()})(cachedLayer,renderStroke);
  `},bundle:true,write:false}).outputFiles[0].text;
  const result = await win.webContents.executeJavaScript('try {'+code+'\nwindow.result} catch(e){String(e.stack)}');
  assert.equal(result,true);
  app.exit(0);
}).catch(error=>{console.error(error);app.exit(1)});
