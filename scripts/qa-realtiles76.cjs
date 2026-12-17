// Node 24+   node scripts/qa-realtiles76.cjs project.celsketch [more.celsketch ...]
// Compare the transparent artwork before camera, post-processing and paper.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { createHash } = require('node:crypto');
const { execFileSync } = require('node:child_process');
const { pathToFileURL } = require('node:url');
const { buildSync } = require('esbuild');
const { unpackProjectPayload } = require('../src/utils/projectCodec.ts');

function verify(api, project, size) {
  const { TileProjection, renderFrameToCanvas, getEffectiveFrameStrokes: strokes,
    supportsLayer, strokeBounds } = api;
  const { width: w, height: h, layers } = project;
  if (![w,h].every(n => Number.isSafeInteger(n) && n > 0) || w*h > 8388608) {
    throw Error('Unsupported canvas dimensions');
  }
  const engine = new TileProjection(w, h, size);
  const oracle = document.createElement('canvas');
  const frames = new Set([1]);
  for (const layer of layers) {
    for (const key of Object.keys(layer.frames)) {
      const n = Number(key);
      if (Number.isInteger(n) && n > 0 && n <= project.totalFrames) frames.add(n);
    }
  }
  const candidates = [];
  for (const frame of frames) {
    let total = 0, eligible = 0, intact = true;
    for (const layer of layers) {
      const supported = supportsLayer(layer);
      if (!supported) intact = false;
      for (const stroke of strokes(layer, frame)) {
        total++;
        if (!supported || !strokeBounds(stroke)) intact = false;
        else if (layer.visible && layer.opacity) eligible++;
      }
    }
    if (total) candidates.push({ frame, total, eligible, intact });
  }
  candidates.sort((a,b) => b.eligible - a.eligible || b.total - a.total);
  const originals = candidates.filter(c => c.intact && c.eligible).slice(0, 2);
  const mixed = candidates.find(c => !c.intact);
  const checks = [];
  let gpu;
  function pixels(canvas) {
    if (canvas.width !== w || canvas.height !== h || canvas.getContext('2d').isContextLost()) {
      throw Error('Invalid rendering surface');
    }
    // Keep repeated readbacks off the surface borrowed from the tile engine.
    const copy = document.createElement('canvas');
    copy.width = w;
    copy.height = h;
    const ctx = copy.getContext('2d');
    ctx.drawImage(canvas, 0, 0);
    const data = ctx.getImageData(0, 0, w, h).data;
    if (ctx.isContextLost()) throw Error('Readback lost');
    copy.width = 0;
    return data;
  }
  function check(label, stack, frame) {
    const image = engine.update(stack, frame);
    if (!image) throw Error('Unexpected fallback at ' + label);
    renderFrameToCanvas(oracle, stack, frame, w, h, null, false);
    const a = pixels(image), b = pixels(oracle);
    let changed = 0, max = 0, over2 = 0, painted = 0, first;
    for (let i = 0; i < a.length; i += 4) {
      if (b[i+3]) painted++;
      const d = Math.max(Math.abs(a[i]-b[i]), Math.abs(a[i+1]-b[i+1]),
        Math.abs(a[i+2]-b[i+2]), Math.abs(a[i+3]-b[i+3]));
      if (!d) continue;
      first ??= [i/4 % w, Math.floor(i/4 / w)];
      changed++;
      if (d > 2) over2++;
      max = Math.max(max, d);
    }
    checks.push({ label, frame, painted, changed, over2, max, first, tiles: engine.stats.tiles });
  }
  function exercise(stack, frame, kind) {
    check(kind, stack, frame);
    check(kind + '/repeat', stack, frame);
    if (engine.stats.tiles) throw Error('Unchanged frame repainted');
    const index = stack.findIndex(l => l.visible && l.opacity && strokes(l, frame).length);
    const layer = stack[index];
    const marks = strokes(layer, frame);
    const shortened = stack.slice();
    shortened[index] = { ...layer, frames: { ...layer.frames, [frame]: marks.slice(0,-1) } };
    check(kind + '/undo', shortened, frame);
    check(kind + '/append', stack, frame);
    const lower = stack.findLastIndex(l => l.visible && l.opacity && strokes(l, frame).length);
    const faded = stack.slice();
    faded[lower] = { ...stack[lower], opacity: stack[lower].opacity * 0.41 };
    check(kind + '/opacity', faded, frame);
    check(kind + '/restore', stack, frame);
  }
  try {
    if (mixed && engine.update(layers, mixed.frame) !== null) throw Error('Unsafe fallback');
    for (const original of originals) exercise(layers, original.frame, 'original');
    if (mixed?.eligible) {
      // Explicitly derived sample. Never count these as intact project comparisons.
      const subset = layers.filter(supportsLayer).map(layer => ({
        ...layer, frames: { [mixed.frame]: strokes(layer, mixed.frame).filter(s => strokeBounds(s)) }
      }));
      exercise(subset, mixed.frame, 'subset');
      if (api.compareGpu) gpu = api.compareGpu(subset, mixed.frame, w, h);
    }
    return { gpu, size, w, h, originals, fallback: mixed, checks };
  } finally {
    engine.dispose();
    oracle.width = 0;
  }
}

function bundle() {
  return buildSync({
    stdin: {
      resolveDir: path.resolve(__dirname, '../src'),
      contents: `
        ${process.env.QA_GPU ? "export { compareGpu } from '../scripts/compareRealGpu';" : ""}
        export { TileProjection } from './tiles/projection';
        export { supportsLayer, strokeBounds } from './tiles/eligibility';
        export { getEffectiveFrameStrokes } from './utils/frameIndex';
        export { renderFrameToCanvas } from './utils/frameRenderer';
      `
    },
    bundle: true, write: false, platform: 'browser', format: 'iife', globalName: 'qa',
    define: { 'import.meta.env.DEV': 'false' }
  }).outputFiles[0].text;
}

const hash = bytes => createHash('sha256').update(bytes).digest('hex');

async function inspect(file, executable, source, size) {
  const bytes = fs.readFileSync(file);
  const digest = hash(bytes);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qa-realtiles76-'));
  try {
    const project = await unpackProjectPayload({ bytes: new Uint8Array(bytes) });
    const html = path.join(dir, 'index.html');
    fs.writeFileSync(html, '<!doctype html><body><script src="qa.js"></script>');
    const data = JSON.stringify(JSON.stringify(project));
    fs.writeFileSync(path.join(dir, 'qa.js'), source + `
      try {
        const report = (${verify})(qa, JSON.parse(${data}), ${size});
        document.title = encodeURIComponent(JSON.stringify(report));
      } catch (err) {
        document.title = encodeURIComponent(JSON.stringify({ error: err.stack }));
      }`);
    const dom = execFileSync(executable, [
      '--headless=new', '--enable-gpu', '--no-first-run', '--disable-extensions',
      '--disable-background-networking', '--user-data-dir=' + path.join(dir, 'profile'),
      '--dump-dom', pathToFileURL(html).href
    ], { encoding: 'utf8', windowsHide: true, timeout: 60000 });
    const title = dom.match(/<title>([^<]+)<\/title>/);
    if (!title) throw Error('Missing browser result');
    const result = JSON.parse(decodeURIComponent(title[1]));
    if (result.error) throw Error(result.error);
    return { file: path.basename(file), sha256: digest, ...result };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
    if (hash(fs.readFileSync(file)) !== digest) throw Error('Original changed: ' + file);
  }
}

async function main() {
  const files = process.argv.slice(2);
  if (!files.length) throw Error('Pass one or more .celsketch file paths');
  const size = Number(process.env.TILE_SIZE || 128);
  if (![64,128,256].includes(size)) throw Error('Expected TILE_SIZE 64, 128 or 256');
  const executable = [
    process.env.CHROME_PATH,
    path.join(process.env.ProgramFiles || '', 'Google/Chrome/Application/chrome.exe'),
    path.join(process.env['ProgramFiles(x86)'] || '', 'Microsoft/Edge/Application/msedge.exe'),
    '/usr/bin/google-chrome', '/usr/bin/chromium'
  ].find(file => file && fs.existsSync(file));
  if (!executable) throw Error('Set CHROME_PATH');
  const source = bundle();
  let compared = 0, differences = 0, visible = 0;
  for (const file of files) {
    try {
      const result = await inspect(file, executable, source, size);
      console.log(JSON.stringify(result));
      compared += result.checks.length;
      if (result.gpu?.changed || result.gpu?.repeatedDiff) process.exitCode = 1;
      differences += result.checks.filter(c => c.changed).length;
      visible += result.checks.filter(c => c.painted).length;
    } catch (error) {
      console.error(file, error.message);
      process.exitCode = 1;
    }
  }
  console.log({ compared, differences, visible });
  if (!visible || differences) process.exitCode = 1;
}
main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
