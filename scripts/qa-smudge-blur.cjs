const { app, BrowserWindow } = require('electron');
const { buildSync } = require('esbuild');
const assert = require('node:assert/strict');
const path = require('node:path');

function compare() {
  function sample(preset, reverse, shortStart=false) {
    const canvas = document.createElement('canvas');
    canvas.width = 320;
    canvas.height = 160;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.fillStyle = '#f00';
    ctx.fillRect(0, 0, 160, 160);
    ctx.fillStyle = '#00f';
    ctx.fillRect(160, 0, 160, 160);
    const points = Array.from({ length: 49 }, (_, i) => ({
      x: 64 + i * 4, y: 80, pressure: 1
    }));
    if (reverse) points.reverse();
    if (shortStart) points.splice(0,20);
    Renderer.renderStroke(ctx, {
      tool: 'brush', preset, points, size: 40, opacity: 1, color: '#00ff00'
    });
    const row = ctx.getImageData(0, 80, 320, 1).data;
    const channel = (distance, forward) =>
      row[(reverse ? 159 - distance : 160 + distance) * 4 + (reverse === forward ? 2 : 0)];
    let mixed = 0;
    for (let x = 0; x < 320; x++) {
      const [r,g,b,a] = row.slice(x*4,x*4+4);
      if (g || a !== 255) throw Error(preset + ': unexpected green or alpha at ' + x);
      if (r >= 8 && b >= 8) mixed++;
    }
    const fringe = ctx.getImageData(reverse ? 159 : 160, 99, 1, 1).data[reverse ? 2 : 0];
    return { preset, reverse, mixed, fringe, ahead: channel(20,true), behind: channel(-21,false),
      edge: channel(0,true), corner: [...ctx.getImageData(0,0,1,1).data] };
  }
  return [false,true].flatMap(reverse => [
    sample('blur_smudge',reverse), sample('blur_soft',reverse),
    sample('blur_drag',reverse), sample('blur_drag',reverse,true)
  ]);
}

app.whenReady().then(async () => {
  const code = buildSync({
    entryPoints: [path.resolve(__dirname,'../src/utils/canvasRenderer.ts')],
    bundle: true, write: false, format: 'iife', globalName: 'Renderer',
    define: { 'import.meta.env.DEV': 'false' }
  }).outputFiles[0].text;
  const win = new BrowserWindow({ show: false, webPreferences: { partition: 'smudge-qa' } });
  await win.loadURL('data:text/html,<html></html>');
  const results = await win.webContents.executeJavaScript(code + '\n(' + compare + ')()');
  console.table(results);
  for (const result of results) {
    assert.deepEqual(result.corner, [255,0,0,255]);
    assert.ok(result.mixed > 0 && result.edge > 0, result.preset + ' must mix colors');
  }
  for (const i of [0,4]) {
    const [cloud, blur, drag, starting] = results.slice(i,i+4);
    assert.ok(cloud.ahead > blur.ahead && cloud.ahead > cloud.behind, 'expected directional pickup');
    assert.ok(drag.ahead > drag.behind && drag.ahead < cloud.ahead, 'expected lighter directional pickup');
    assert.ok(drag.fringe > 0 && drag.fringe < drag.edge, 'expected feathered edge');
    assert.ok(starting.edge < drag.edge, 'expected pickup to grow with travel');
    assert.ok(Math.abs(blur.ahead - blur.behind) <= 5, 'expected local blur');
  }
  console.log('PASS');
  app.exit(0);
}).catch(error => { console.error(error); app.exit(1); });
