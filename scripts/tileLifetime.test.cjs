// node --test scripts/tileLifetime.test.cjs
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const execFile = require('node:util').promisify(require('node:child_process').execFile);

const chrome = process.env.CHROME_PATH || [
  path.join(process.env.PROGRAMFILES || '', 'Google/Chrome/Application/chrome.exe'),
  path.join(process.env.LOCALAPPDATA || '', 'Google/Chrome/Application/chrome.exe'),
  '/usr/bin/chromium', '/usr/bin/google-chrome'
].find(file => fs.existsSync(file));

// These checks deliberately keep borrowed canvases reachable. Zero area
// verifies explicit release independently of GC or GPU driver scheduling.
function exercise({ TileProjection, presentProjection, renderFrameToCanvas, fixture }) {
  const results = [];
  function check(value, message) {
    if (!value) throw Error(message);
  }
  function scenario(name, fn) {
    try {
      fn();
      results.push({ name });
    } catch (error) {
      results.push({ name, error: error.stack });
    }
  }
  const [upper, lower] = fixture(128, 96, 2);
  function line(layer, y, color) {
    return {
      ...layer.frames[1][0], color, size: 10,
      points: [{ x: 12, y, pressure: 1 }, { x: 116, y, pressure: 1 }]
    };
  }
  const ink = line(upper, 32, '#ff0000');
  const top = { ...upper, frames: { 1: [ink] } };
  const back = { ...lower, frames: { 1: [line(lower, 36, '#0000ff')] } };
  const released = c => c.width * c.height === 0;
  const owned = engine => [engine.output.canvas, engine.scratch.canvas, ...engine.bases.values()];

  scenario('dispose frees output, scratch and cached backgrounds, then permits reuse', () => {
    const engine = new TileProjection(128, 96, 64);
    const original = engine.update([top, back], 1);
    check(engine.bases.size > 0, 'fixture did not populate background cache');
    const old = owned(engine);
    engine.dispose();
    engine.dispose();
    check(old.every(released), 'canvas still has a backing area');
    check(!engine.output && !engine.scratch && !engine.bases.size && !engine.rows.length,
      'projection retained document or surface references');
    const next = engine.update([top, back], 1);
    check(next && next !== original && !released(next), 'projection failed to restart');
    engine.dispose();
  });

  scenario('unsupported input releases prior resources and cannot leak stale pixels', () => {
    const engine = new TileProjection(128, 96, 64);
    engine.update([top, back], 1);
    const old = owned(engine);
    check(engine.update([{ ...top, clippingMask: true }], 1) === null, 'expected fallback');
    check(old.every(released), 'fallback retained a backing area');
    const empty = engine.update([], 1);
    check(!empty.getContext('2d').getImageData(0, 0, 128, 96).data.some(Boolean), 'stale output');
    engine.dispose();
  });

  scenario('4K compact and dense transitions release superseded scratch canvases', () => {
    const engine = new TileProjection(3840, 2160, 128);
    const out = engine.update([top, back], 1);
    const small = engine.scratch.canvas;
    check(small.width < out.width && small.height < out.height, 'missing compact scratch');
    const strokes = Array.from({ length: 128 }, (_, i) => ({ ...ink, id: String(i) }));
    const dense = { ...top, frames: { 1: strokes } };
    check(engine.update([dense, back], 1) === out, 'output was reallocated');
    const large = engine.scratch.canvas;
    check(released(small) && large.width === 3840 && large.height === 2160, 'scratch growth');
    engine.update([top, back], 1);
    check(released(large), 'dense scratch retained');
    const scratch = engine.scratch.canvas;
    const bases = [...engine.bases.values()];
    engine.update([{ ...top, visible: false }, back], 1);
    check(released(scratch) && bases.every(released), 'hidden foreground retained surfaces');
    check(!engine.scratch && !engine.bases.size && !released(out), 'wrong ownership after hide');
    engine.dispose();
  });

  scenario('transparent edits, erasing, hiding and removing layers match full RGBA', () => {
    const engine = new TileProjection(128, 96, 64);
    const oracle = document.createElement('canvas');
    oracle.width = 128;
    oracle.height = 96;
    const eraser = { ...ink, id: 'erase', tool: 'eraser', preset: undefined, size: 16 };
    const translucent = { ...top, opacity: .5 };
    const blue = { ...back, opacity: .5 };
    const erased = { ...top, frames: { 1: [ink, eraser] } };
    const frames = [[top, blue], [translucent, blue], [erased, blue], [top, blue],
      [{ ...top, visible: false }, blue], [translucent], [{ ...top, opacity: 0 }], []];
    for (const [i, layers] of frames.entries()) {
      const actual = engine.update(layers, 1);
      renderFrameToCanvas(oracle, layers, 1, 128, 96, null, false);
      const read = c => c.getContext('2d').getImageData(0, 0, 128, 96).data;
      const expected = read(oracle);
      if (i === 1) check(expected.some((v, j) => j % 4 === 3 && v > 0 && v < 255), 'no partial alpha');
      const mismatch = read(actual).findIndex((v, j) => v !== expected[j]);
      check(mismatch === -1, 'frame ' + i + ', RGBA byte ' + mismatch);
    }
    engine.dispose();
    oracle.width = 0;
  });

  scenario('transparent Navigator clears previous paper and released sources', () => {
    const engine = new TileProjection(128, 96, 64);
    const source = engine.update([top], 1);
    const nav = document.createElement('canvas');
    nav.width = 64;
    nav.height = 48;
    const ctx = nav.getContext('2d');
    const alpha = (x, y) => ctx.getImageData(x, y, 1, 1).data[3];
    presentProjection(source, nav, '#ffffff');
    check(alpha(0, 0) === 255, 'missing paper');
    presentProjection(source, nav, null);
    check(alpha(0, 0) === 0 && alpha(32, 16) > 0, 'paper or ink mismatch');
    engine.dispose();
    presentProjection(source, nav, null);
    check(!ctx.getImageData(0, 0, 64, 48).data.some(Boolean), 'stale Navigator ink');
    nav.width = 0;
  });
  return results;
}

test('tile lifetime and transparency in isolated Chromium', {
  skip: chrome ? false : 'Set CHROME_PATH to a Chromium executable'
}, async t => {
  // Only the test entry and its dependencies run in memory. No app startup or dist.
  const js = require('esbuild').buildSync({
    stdin: {
      resolveDir: path.resolve(__dirname, '..'),
      contents: `
        import { TileProjection } from './src/tiles/projection';
        import { presentProjection } from './src/tiles/presentation';
        import { renderFrameToCanvas } from './src/utils/frameRenderer';
        import { fixture } from './scripts/tiles/fixture';
        const results = (${exercise.toString()})({ TileProjection, presentProjection, renderFrameToCanvas, fixture });
        document.body.textContent = encodeURIComponent(JSON.stringify(results));
      `
    }, bundle: true, write: false, platform: 'browser'
  }).outputFiles[0].contents;
  const server = http.createServer((req, res) => {
    if (req.url === '/test.js') res.end(js);
    else res.end('<!doctype html><body><script src="/test.js"></script></body>');
  });
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'cs-tile-life-'));
  try {
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    });
    const { stdout } = await execFile(chrome, [
      '--headless', '--no-first-run', '--disable-extensions', '--disable-background-networking',
      '--user-data-dir=' + profile, '--dump-dom', 'http://127.0.0.1:' + server.address().port
    ], { windowsHide: true, timeout: 45000 });
    const body = stdout.match(/<body>([\s\S]*?)<\/body>/)?.[1];
    assert.ok(body?.startsWith('%5B'), 'Missing browser results: ' + body);
    const results = JSON.parse(decodeURIComponent(body));
    assert.equal(results.length, 5);
    for (const { name, error } of results) {
      await t.test(name, () => { if (error) assert.fail(error); });
    }
  } finally {
    server.close();
    fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
  }
});
