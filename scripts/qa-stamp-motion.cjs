// From the project root: node_modules/.bin/electron scripts/qa-stamp-motion.cjs
const { app, BrowserWindow } = require('electron');
const { buildSync } = require('esbuild');
const path = require('node:path');

async function check() {
  const failures = [];
  function expect(ok, label, details = '') {
    if (!ok) failures.push(label + ' ' + details);
  }
  const tip = document.createElement('canvas');
  tip.width = 48;
  tip.height = 16;
  tip.getContext('2d').fillRect(0, 0, 48, 16);
  const url = tip.toDataURL();
  await qa.getCachedImage(url).decode();

  const curve = [1/3, 2/3];
  const node = { inputs: [0, 0], percent: 100, curve };
  const graph = { outputs: [0, 1], stamp: 5, nodes: [
    { ...node, kind: 'time', wave: 'ramp', frequency: 1 },
    { ...node, kind: 'math', op: 'max' }, // max(p,p) passes pressure unchanged
    { ...node, kind: 'stamp', modulation: { x: 3, y: 4, rotation: 3, aspect: 4 } }
  ] };
  const modulation = {};
  for (const [key, id] of Object.entries(graph.nodes[2].modulation)) {
    modulation[key] = qa.compileProgram(graph, id, [curve, curve, curve]);
    if (!modulation[key]?.length) throw Error('Missing program for ' + key);
  }
  function stroke(modulation, elapsedMs, pressure) {
    const stamp = { frames: [url], durations: [100], spacing: 80, speed: 1 };
    if (modulation) stamp.modulation = modulation;
    return { tool: 'brush', preset: 'sai_pen', color: '#000000', size: 48,
      minSizeRatio: 1, opacity: 1, pressureMapping: { stamp, size: curve, opacity: curve, originalInk: true },
      points: [{ x: 128, y: 128, pressure, elapsedMs }] };
  }
  const originals = [stroke(modulation, 125, .25), stroke(modulation, 375, .75),
    stroke(undefined, 125, .25)];
  const expected = JSON.stringify(originals);
  const bytes = await qa.packProjectToZip({ layers: [{ frames: { 1: originals } }] });
  const restored = (await qa.unpackProjectPayload({ bytes })).layers[0].frames[1];
  expect(JSON.stringify(restored) === expected, 'codec roundtrip');

  // Alpha-weighted principal axes separate rotation from stretch and ink opacity.
  function pixels(s) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 256;
    const ctx = canvas.getContext('2d');
    qa.renderStroke(ctx, s);
    const data = ctx.getImageData(0, 0, 256, 256).data;
    let mass=0, x=0, y=0, xx=0, yy=0, xy=0;
    for (let i=0; i<data.length; i+=4) {
      const a=data[i+3];
      if (!a) continue;
      const u=(i/4)%256+.5, v=Math.floor(i/1024)+.5;
      mass+=a; x+=a*u; y+=a*v; xx+=a*u*u; yy+=a*v*v; xy+=a*u*v;
    }
    if (!mass) throw Error('No visible stamp');
    x/=mass; y/=mass;
    xx=xx/mass-x*x; yy=yy/mass-y*y; xy=xy/mass-x*y;
    return { x, y, rotation: Math.atan2(2*xy, xx-yy)/2,
      aspect: Math.hypot(xx-yy, 2*xy)/(xx+yy), data };
  }
  restored.forEach((s, i) => {
    const before = pixels(originals[i]).data;
    expect(pixels(s).data.every((a,j) => a === before[j]), 'codec pixels ' + i);
  });
  const base = pixels(restored[2]);
  expect(Math.abs(base.x-128)<.1 && Math.abs(base.y-128)<.1 &&
    Math.abs(base.rotation)<.01 && Math.abs(base.aspect-.8)<.02, 'legacy geometry');
  for (const key of Object.keys(modulation)) {
    const partial = { [key]: restored[0].pressureMapping.stamp.modulation[key] };
    const time = key === 'x' || key === 'rotation';
    const a = pixels(stroke(partial, 125, .25));
    const b = pixels(stroke(partial, time ? 375 : 125, time ? .25 : .75));
    const delta = key === 'rotation' ? Math.abs(Math.sin(a[key]-b[key])) : Math.abs(a[key]-b[key]);
    expect(delta > (key === 'x' || key === 'y' ? .5 : .01),
      key + (time ? ' (time)' : ' (pressure)'), a[key] + ' -> ' + b[key]);
    for (const axis of ['x','y']) {
      if (axis !== key) expect([a,b].every(p => Math.abs(p[axis]-128)<.6), key+' shifted '+axis);
    }
  }
  return failures;
}

app.whenReady().then(async () => {
  const code = buildSync({
    stdin: { resolveDir: path.resolve(__dirname, '..'), contents: `
      export {renderStroke} from './src/utils/canvasRenderer';
      export {getCachedImage} from './src/utils/layerResolver';
      export {compileProgram} from './src/utils/brushProgram';
      export {packProjectToZip, unpackProjectPayload} from './src/utils/projectCodec';
    ` },
    bundle: true, write: false, platform: 'browser', format: 'iife', globalName: 'qa'
  }).outputFiles[0].text;
  const win = new BrowserWindow({show:false});
  await win.loadURL('about:blank');
  const failures = await win.webContents.executeJavaScript(code+'\n('+check+')().catch(e => [e.stack])');
  if (failures.length) throw Error(failures.join('\n'));
  console.log('PASS stamp motion, legacy geometry and codec');
  app.exit(0);
}).catch(error => { console.error(error); app.exit(1); });
