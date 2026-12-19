// node --test scripts/tileMemory.test.cjs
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

function exercise({ TileProjection, renderFrameToCanvas, fixture }) {
  const name = 'eviction, foreground shrink and undo preserve every RGBA byte';
  const size = 1536;
  const engine = new TileProjection(size, size, 256);
  const oracle = document.createElement('canvas');
  oracle.width = oracle.height = size;
  try {
    const [top, back] = fixture(size, size, 2).map(layer => {
      const strokes = Array.from({ length: 6 }, (_, i) => {
        const y = 128 + 256 * i;
        return { ...layer.frames[1][0], id: layer.id + i,
          points: [{ x: 16, y, pressure: 1 }, { x: size - 16, y, pressure: 1 }] };
      });
      return { ...layer, opacity: .5, frames: { 1: strokes } };
    });
    const small = { ...top, frames: { 1: top.frames[1].slice(0, 1) } };
    const read = c => c.getContext('2d').getImageData(0, 0, size, size).data;
    let peak = 0;
    const solid = { ...top, opacity: 1 }, short = { ...small, opacity: 1 };
    const partial = { ...solid, frames: { 1: solid.frames[1].slice(0, 4) } };
    let retained;
    for (const upper of [solid, partial, solid, short, solid, top, small, top, { ...top, opacity: .75 }]) {
      const layers = [upper, back];
      const actual = engine.update(layers, 1);
      if (upper === partial && (!retained || engine.rows[0].bins.get(0) !== retained))
        throw Error('Undo rebuilt an unaffected tile');
      if (upper === solid) retained = engine.rows[0].bins.get(0);
      renderFrameToCanvas(oracle, layers, 1, size, size, null, false);
      const expected = read(oracle);
      const mismatch = read(actual).findIndex((v, i) => v !== expected[i]);
      if (mismatch !== -1) throw Error('RGBA mismatch at byte ' + mismatch);
      const tiles = [...engine.bases.values()];
      const bytes = tiles.reduce((n, c) => n + 4 * c.width * c.height, 0);
      const info = engine.diagnostics();
      if (info.cached !== tiles.length || info.bytes !== bytes || info.updated > info.total) throw Error('Tile counters mismatch');
      peak = Math.max(peak, bytes);
      if (bytes > 2 * 1024 ** 2) throw Error('Cache bytes: ' + bytes);
      if (upper === solid && !tiles.length && !peak) throw Error('Cache never populated');
      if (upper.opacity < 1 && tiles.length) throw Error("Overlapping alpha retained cropped tiles");
      if ((upper === small || upper === short) && [...engine.bases.keys()].some(k => k >= 6))
        throw Error('Retained background outside foreground');
    }
    const points = Array.from({ length: 1024 }, (_, i) => ({
      x: 10.25 + i * 1.45, y: 12.75 + i * 1.44, pressure: .2 + (i % 32) / 40
    }));
    const line = { ...back.frames[1][0], points };
    const long = { ...back, opacity: 1, frames: { 1: [line] } };
    for (const [step, upper] of [short, solid, short].entries()) {
      const layers = [upper, long];
      const actual = engine.update(layers, 1);
      if (step === 0 && engine.stats.strokes !== 2)
        throw Error('Repeated long path ' + engine.stats.strokes);
      renderFrameToCanvas(oracle, layers, 1, size, size, null, false);
      const expected = read(oracle);
      const mismatch = read(actual).findIndex((v, i) => v !== expected[i]);
      if (mismatch !== -1) throw Error('Long path mismatch at byte ' + mismatch);
    }
    return [{ name: name + ' (peak cache ' + peak + ' bytes)' }];
  } catch (error) {
    return [{ name, error: error.stack }];
  } finally {
    engine.dispose();
    if (engine.diagnostics()) throw Error('Stale counters');
    oracle.width = 0;
  }
}

test('background cache budget and RGBA in isolated Chromium', {
  skip: chrome ? false : 'Set CHROME_PATH to a Chromium executable'
}, async t => {
  // Only the test entry and its dependencies run in memory. No app startup or dist.
  const js = require('esbuild').buildSync({
    stdin: {
      resolveDir: path.resolve(__dirname, '..'),
      contents: `
        import { TileProjection } from './src/tiles/projection';

        import { renderFrameToCanvas } from './src/utils/frameRenderer';
        import { fixture } from './scripts/tiles/fixture';
        const results = (${exercise.toString()})({ TileProjection, renderFrameToCanvas, fixture });
        document.body.textContent = encodeURIComponent(JSON.stringify(results));
      `
    }, bundle: true, write: false, platform: 'browser'
  }).outputFiles[0].contents;
  const server = http.createServer((req, res) => {
    if (req.url === '/test.js') res.end(js);
    else res.end('<!doctype html><body><script src="/test.js"></script></body>');
  });
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'cs-tile-memory-'));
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
    assert.equal(results.length, 1);
    for (const { name, error } of results) {
      await t.test(name, () => { if (error) assert.fail(error); });
    }
  } finally {
    server.close();
    fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
  }
});
