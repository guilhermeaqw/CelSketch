// node_modules/.bin/electron scripts/liveTileBackdrop.electron.test.cjs
const { app, BrowserWindow } = require('electron');
const { buildSync } = require('esbuild');
const path = require('node:path');
const assert = require('node:assert/strict');

function exercise({ LiveComposition, reference, canvas, fixture, mark, renderStroke }) {
  const width = 769, height = 437;
  const live = new LiveComposition();
  const oracle = reference(width, height);
  const target = canvas(width, height).getContext('2d');
  const tmp = canvas(width, height).getContext('2d');
  const read = source => {
    const tmp = canvas(width,height).getContext('2d');
    tmp.clearRect(0, 0, width, height);
    tmp.drawImage(source, 0, 0);
    return tmp.getImageData(0, 0, width, height).data;
  };
  let checks = 0;
  function compare(layers, projected, ready = true) {
    const ordered = [...layers].reverse();
    target.clearRect(0, 0, width, height);
    let active = 0;
    live.draw(target, ordered, layers[0].id, true, false, [1], (ctx, start, end) => {
      for (const layer of ordered.slice(start, end)) {
        if (layer === layers[0]) active++;
        if (!layer.visible) continue;
        tmp.clearRect(0, 0, width, height);
        for (const stroke of layer.frames[1]) renderStroke(tmp, stroke);
        ctx.save();
        ctx.globalAlpha = layer.opacity;
        ctx.drawImage(tmp.canvas, 0, 0);
        ctx.restore();
      }
    }, false, {width, height, share: {layers, frame: 1, ready: () => ready}});
    if (active !== 1 || !!live.tiles.projection !== projected) throw Error('wrong path ' + checks);
    const actual = read(target.canvas), expected = read(oracle.update(layers));
    const mismatch = actual.findIndex((v, i) => v !== expected[i]);
    if (mismatch >= 0) throw Error('case ' + checks + ' RGBA byte ' + mismatch);
    checks++;
  }
  const initial = fixture(width, height, 6);
  const edit = initial.slice();
  edit[1] = {...edit[1], frames:{1:[...edit[1].frames[1], mark(width,height,1)]}};
  compare(initial, true);
  compare(edit, true);
  compare(initial, true);
  compare(edit, false, false);
  compare(initial, true);
  const output = live.tiles.projection.output.canvas;
  compare(initial.map((layer,i) => i === 1 ? {...layer, alphaLock:true} : layer), false);
  if (output.width) throw Error('retained after fallback');
  compare(initial, true);
  const last = live.tiles.projection.output.canvas;
  live.clear();
  oracle.dispose();
  if (last.width) throw Error('retained after clear');
  const large = fixture(1920,1080,3);
  live.draw(target, [...large].reverse(), large[0].id, true, true, [1], () => {}, false,
    {width:1920,height:1080,share:{layers:large,frame:1,ready:()=>true}});
  if (live.tiles.projection) throw Error('eco budget exceeded');
  live.clear();
  return checks;
}

app.whenReady().then(async () => {
  const win = new BrowserWindow({show:false,webPreferences:{partition:'backdrop-test'}});
  await win.loadURL('about:blank');
  const code = buildSync({stdin:{resolveDir:path.resolve(__dirname,'..'),contents:`
    import {TileProjection} from './src/tiles/projection';
    import {LiveComposition} from './src/components/canvas/liveComposition.ts';
    import {fixture, mark} from './scripts/tiles/fixture';
    import {reference, canvas} from './scripts/tiles/reference';
    import {renderStroke} from './src/utils/strokePainter';
    window.expire = async () => {
      const engine = new TileProjection(3840,2160,128);
      const [a,b,c] = fixture(3840,2160,3);
      const ink = a.frames[1][0];
      const rows = [a,b,c].map(l => ({...l,opacity:.6, frames:{1:[ink]}}));
      const canvas = engine.update(rows,1);
      const scratch = engine.scratch.canvas;
      if (scratch.width !== 3840) throw Error('missing full scratch');
      await new Promise(r=>setTimeout(r,1800));
      if (scratch.width || engine.scratch || engine.update(rows,1) !== canvas) throw Error('expiry');
      const next = [{...rows[0],opacity:.25},...rows.slice(1)];
      if (!engine.update(next,1) || !engine.scratch) throw Error('rebuild');
      engine.dispose();
      return true;
    };
    window.run = () => (${exercise.toString()})({LiveComposition,reference,canvas,fixture,mark,renderStroke});
  `},bundle:true,write:false}).outputFiles[0].text;
  await win.webContents.executeJavaScript(code);
  const checks = await win.webContents.executeJavaScript('try { run() } catch(e) { String(e.stack) }');
  assert.equal(checks,7);
  assert.equal(await win.webContents.executeJavaScript('expire()'),true);
  console.log(checks, 'RGBA comparisons passed, disposal and eco budget passed');
  app.exit(0);
}).catch(error=>{console.error(error);app.exit(1)});
