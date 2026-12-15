// Run from CelSketch with node_modules/.bin/electron scripts/qa-stamp-mix.cjs
const {app, BrowserWindow} = require('electron');
const {buildSync} = require('esbuild');
const path = require('node:path');

async function check() {
  const failures = [];
  function equal(label, actual, expected) {
    if (JSON.stringify(actual) !== JSON.stringify(expected))
      failures.push(label + ': got ' + JSON.stringify(actual) + ', expected ' + JSON.stringify(expected));
  }
  const curve = [1/3, 2/3];
  const common = {inputs:[0,0], percent:100, curve};
  const graph = {
    outputs:[1,2], stamp:5, overlays:[6,7],
    nodes:[
      {...common, kind:'curve'},
      {...common, kind:'math', op:'max'}, // max(p,p) is pressure
      {...common, kind:'stamp', weight:75},
      {...common, kind:'stamp', weight:50, weightInput:4},
      {...common, kind:'stamp', weight:25, weightInput:0}
    ]
  };
  const pressure = qa.compileProgram(graph, 4, [curve,curve,curve]);
  if (!pressure?.length) throw Error('Missing pressure program');

  function surface() {
    const c = document.createElement('canvas');
    c.width = c.height = 32;
    return c.getContext('2d', {willReadFrequently:true});
  }
  const images = await Promise.all(['#f00','#0f0','#00f'].map(async color => {
    const ctx = surface();
    ctx.fillStyle = color;
    ctx.fillRect(0,0,32,32);
    const img = qa.getCachedImage(ctx.canvas.toDataURL());
    await img.decode();
    return img;
  }));
  function compare(label, weights, p=1, signal=-1, order=[0,1,2], opacity=1, multiplier=1) {
    const expected = surface(), actual = surface();
    const tips = order.map(i => {
      const tip = {frames:[images[i].src], durations:[100], speed:1, spacing:80};
      if (weights[i] !== undefined) tip.weight = weights[i];
      if (i === signal) tip.weightCode = pressure;
      expected.globalCompositeOperation = 'source-over';
      expected.globalAlpha = opacity * multiplier * (weights[i] ?? 1) * (i === signal ? p : 1);
      expected.drawImage(images[i],0,0);
      return tip;
    });
    const [stamp,...overlays] = tips;
    if (overlays.length) stamp.overlays = overlays;
    qa.renderStroke(actual, {
      tool:'brush', preset:'sai_pen', color:'#000000', size:32, minSizeRatio:1, opacity,
      points:[{x:16,y:16,pressure:p,elapsedMs:0}],
      pressureMapping:{stamp,size:curve,opacity:curve,originalInk:true}
    }, undefined, multiplier);
    const pixel = ctx => Array.from(ctx.getImageData(16,16,1,1).data);
    const got = pixel(actual), want = pixel(expected);
    if (got.some((v,i) => Math.abs(v-want[i]) > 2)) equal(label, got, want);
  }
  compare('legacy', [], 1, -1, [0]);
  compare('default weights', []);
  const weights = graph.nodes.slice(2).map(n => n.weight/100);
  compare('RGB', weights);
  compare('RBG', weights, 1, -1, [0,2,1]);
  compare('zero overlays', [.5,0,0]);
  compare('zero primary', [0,.5,.25]);
  compare('opacity product', weights, .5, 1, [0,1,2], .8, .75);
  for (const p of [0,.25,.75,1]) {
    compare('green pressure '+p, weights, p, 1);
    compare('red pressure '+p, weights, p, 0);
  }

  const shifted = qa.removeNode(graph,3);
  equal('shift primary', shifted.stamp, 4);
  equal('shift overlays', shifted.overlays, [5,6]);
  equal('shift weight input', shifted.nodes[2].weightInput, 3);
  equal('keep input zero', shifted.nodes[3].weightInput, 0);
  const disconnected = qa.removeNode(graph,4);
  equal('disconnect weight', disconnected.nodes[2].weightInput, undefined);
  equal('keep weight', disconnected.nodes[2].weight, 50);
  const removed = qa.removeNode(graph,6);
  equal('keep primary', removed.stamp, 5);
  equal('remove middle tip', removed.overlays, [6]);
  equal('keep blue', removed.nodes[3].weight, 25);
  const promoted = qa.removeNode(graph,5);
  equal('promote first overlay', promoted.stamp, 5);
  equal('retain last overlay', promoted.overlays, [6]);
  equal('promoted weight', promoted.nodes[2].weight, 50);
  equal('promoted signal', promoted.nodes[2].weightInput, 4);
  return failures;
}

app.whenReady().then(async () => {
  const code = buildSync({
    stdin:{resolveDir:path.resolve(__dirname,'..'), contents:`
      export {renderStroke} from './src/utils/canvasRenderer';
      export {getCachedImage} from './src/utils/layerResolver';
      export {compileProgram} from './src/utils/brushProgram';
      export {removeNode} from './src/store/pressureCurves';
    `},
    bundle:true, write:false, platform:'browser', format:'iife', globalName:'qa'
  }).outputFiles[0].text;
  const win = new BrowserWindow({show:false});
  await win.loadURL('about:blank');
  const failures = await win.webContents.executeJavaScript(code+'\n('+check+')().catch(e => [e.stack])');
  if (failures.length) throw Error(failures.join('\n'));
  console.log('PASS stamp mix: 15 pixel comparisons and 13 removeNode checks');
  app.exit(0);
}).catch(e => { console.error(e); app.exit(1); });
