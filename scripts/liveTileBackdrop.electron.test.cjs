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
  function compare(layers, projected, ready = true, selected = 0) {
    const ordered = [...layers].reverse();
    target.clearRect(0, 0, width, height);
    let active = 0;
    live.draw(target, ordered, layers[selected].id, true, false, [1], (ctx, start, end) => {
      if (projected && start < layers.length - selected - 1) throw Error('native backdrop replay');
      for (const layer of ordered.slice(start, end)) {
        if (layer === layers[selected]) {
          if (ctx !== target) throw Error('cached active preview');
          active++;
        }
        if (!layer.visible) continue;
        tmp.clearRect(0, 0, width, height);
        for (const stroke of layer.frames[1]) renderStroke(tmp, stroke);
        ctx.save();
        ctx.globalAlpha = layer.opacity;
        ctx.drawImage(tmp.canvas, 0, 0);
        ctx.restore();
      }
    }, false, {width, height, share: {layers, frame: 1, ready: layer => ready && layer !== layers[selected]}});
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
  if (last.width) throw Error('retained after clear');
  const middle = fixture(width, height, 7);
  compare(middle, true, true, 2);
  const upper = live.bands[1].revision;
  const changed = middle.slice();
  changed[3] = {...middle[3], frames:{1:[...middle[3].frames[1], mark(width,height,2)]}};
  compare(changed, true, true, 2);
  if (live.bands[1].revision !== upper) throw Error('upper band rebuilt');
  compare(middle, false, false, 2);
  compare(changed, true, true, 1);
  compare(middle, true, true, 4);
  compare(middle, false, true, 5);
  live.clear();
  oracle.dispose();
  const large = fixture(1920,1080,3);
  live.draw(target, [...large].reverse(), large[0].id, true, true, [1], () => {}, false,
    {width:1920,height:1080,share:{layers:large,frame:1,ready:()=>true}});
  if (live.tiles.projection) throw Error('eco budget exceeded');
  live.clear();
  return checks;
}

function exercise4K({ LiveComposition, canvas, fixture, mark, renderStroke }) {
  const width = 3840, height = 2160;
  const live = new LiveComposition();
  const target = canvas(width, height).getContext('2d');
  const expected = canvas(width, height).getContext('2d');
  const tmp = canvas(width, height).getContext('2d');
  const initial = fixture(width, height, 4);
  const edited = initial.slice();
  edited[2] = {...initial[2], opacity: .6, frames: {1: [...initial[2].frames[1], mark(width, height, 1)]}};
  const orders = new Map([initial, edited].map(rows => [rows, [...rows].reverse()]));
  const pixels = ctx => {
    // Direct repeated reads can switch only one of the two renderers to software.
    const copy = canvas(width, height).getContext("2d");
    copy.drawImage(ctx.canvas, 0, 0);
    const data = new Uint32Array(copy.getImageData(0, 0, width, height).data.buffer);
    copy.canvas.width = 0;
    return data;
  };
  let checks = 0;
  function compare(label, layers, active, projected, ready = true) {
    const ordered = orders.get(layers);
    const fail = reason => { throw Error('4K ' + label + ': ' + reason); };
    function paint(ctx, start, end) {
      ctx.save();
      for (const layer of ordered.slice(start, end)) {
        tmp.clearRect(0, 0, width, height);
        for (const stroke of layer.frames[1]) renderStroke(tmp, stroke);
        ctx.globalAlpha = layer.opacity;
        ctx.drawImage(tmp.canvas, 0, 0);
      }
      ctx.restore();
    }
    let activePaints = 0;
    target.clearRect(0, 0, width, height);
    live.draw(target, ordered, layers[active].id, true, false, [1], (ctx, start, end) => {
      if (ordered.slice(start, end).includes(layers[active])) {
        if (ctx !== target) fail('active layer cached');
        activePaints++;
      }
      if (projected && ctx !== target) fail('replayed projected backdrop');
      paint(ctx, start, end);
    }, false, {width, height, share: {layers, frame: 1, ready: () => ready}});
    if (activePaints !== 1) fail('active paint count ' + activePaints);
    const band = live.bands[0].context;
    const projection = live.tiles.projection;
    if (!!projection !== projected || live.tiles.ownsPixels(band) !== projected) fail('wrong path');
    if (projected && projection.output !== band) fail('output is not the native band');
    const range = live.borrow(layers, 1, ordered[0]);
    if (ready ? range?.canvas !== band.canvas || range.end !== ordered.length - active - 1 : range) {
      fail('invalid shared range');
    }
    expected.clearRect(0, 0, width, height);
    paint(expected, 0, ordered.length);
    const actual = pixels(target), wanted = pixels(expected);
    for (let i = 0; i < actual.length; i++) {
      if (actual[i] !== wanted[i]) fail(actual[i].toString(16)+' expected '+wanted[i].toString(16)+' RGBA mismatch at ' + i % width + ',' + Math.floor(i / width));
    }
    checks++;
    return band.canvas;
  }
  const output = compare('initial', initial, 0, true);
  if (compare('tile edit', edited, 0, true) !== output) throw Error('4K output replaced');
  compare('switch down', edited, 1, false);
  // Same order enables appending the previous active layer to the lower band.
  compare('switch back', edited, 0, false);
  compare('resume tiles', initial, 0, true);
  compare('restore mark', edited, 0, true);
  compare('unready fallback removes mark', initial, 0, false, false);
  const last = compare('recover', edited, 0, true);
  live.clear();
  if (last.width || live.borrow(edited, 1, edited.at(-1))) throw Error('4K retained after clear');
  for (const ctx of [target, expected, tmp]) ctx.canvas.width = 0;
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
    window.run4K = () => (${exercise4K.toString()})({LiveComposition,canvas,fixture,mark,renderStroke});
  `},bundle:true,write:false}).outputFiles[0].text;
  await win.webContents.executeJavaScript(code);
  const checks = await win.webContents.executeJavaScript('try { run() } catch(e) { String(e.stack) }');
  assert.equal(checks,13);
  const checks4K = await win.webContents.executeJavaScript('try { run4K() } catch(e) { String(e.stack) }');
  assert.equal(checks4K,8);
  assert.equal(await win.webContents.executeJavaScript('expire()'),true);
  console.log(checks, 'RGBA comparisons and', checks4K, '4K comparisons passed, disposal and eco budget passed');
  app.exit(0);
}).catch(error=>{console.error(error);app.exit(1)});
