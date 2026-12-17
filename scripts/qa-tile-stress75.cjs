// node scripts/qa-tile-stress75.cjs   (CHROME_PATH overrides the browser executable)
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const http = require('node:http');
const { buildSync } = require('esbuild');

function exercise({ TileProjection, presentProjection, renderFrameToCanvas, fixture, mark }) {
  const w = 3840, h = 2160, zoom = 1 / 8;
  const edits = 20;
  const canvas = (width, height) => Object.assign(document.createElement('canvas'), { width, height });
  const seeds = fixture(w, h, 2048);
  const initial = seeds.slice(0, 8).map((layer, index) => ({
    ...layer,
    frames: { 1: seeds.slice(index * 256, (index + 1) * 256).flatMap(l => l.frames[1]) }
  }));
  const states = [initial];
  for (let i = 1; i <= edits; i++) {
    const layers = states[i - 1].slice();
    const top = layers[0];
    layers[0] = { ...top, frames: { 1: [...top.frames[1], mark(w, h, i)] } };
    states.push(layers);
  }

  // Read the final image through a copy so readback cannot change the renderer.
  function pixels(source) {
    const copy = canvas(w, h);
    const ctx = copy.getContext('2d');
    ctx.drawImage(source, 0, 0);
    const bytes = ctx.getImageData(0, 0, w, h).data;
    copy.width = 0;
    return bytes;
  }
  function differences(a, b) {
    let count = 0, max = 0;
    for (let i = 0; i < a.length; i += 4) {
      if (a[i] !== b[i] || a[i+1] !== b[i+1] || a[i+2] !== b[i+2] || a[i+3] !== b[i+3]) {
        count++;
        for (let j = i; j < i + 4; j++) max = Math.max(max, Math.abs(a[j] - b[j]));
      }
    }
    return { count, max };
  }
  const oracle = [];
  let final;
  function measure(size) {
    const grid = size ? new TileProjection(w, h, size) : null;
    const full = grid ? null : canvas(w, h);
    const view = canvas(w * zoom, h * zoom);
    const ctx = view.getContext('2d', { willReadFrequently: true });
    const times = [];
    let previewDiff = 0, finalDiff = 0, touched = 0, replayed = 0;
    let firstPreviewDiff = 0, previewMax = 0, finalMax = 0;
    try {
      for (const [i, layers] of states.entries()) {
        const start = performance.now();
        if (full) renderFrameToCanvas(full, layers, 1, w, h, null, false);
        const source = full ?? grid.update(layers, 1);
        if (!source) throw Error('Tile fallback at size ' + size + ', frame ' + i);
        presentProjection(source, view, null);
        // Force completion of the visible result before stopping the clock.
        const rgba = ctx.getImageData(0, 0, view.width, view.height).data;
        times.push(performance.now() - start);
        if (full) oracle.push(rgba);
        else {
          const diff = differences(rgba, oracle[i]);
          if (!i) firstPreviewDiff = diff.count;
          previewDiff += diff.count;
          previewMax = Math.max(previewMax, diff.max);
          if (i) {
            touched += grid.stats.tiles;
            replayed += grid.stats.strokes;
          }
        }
        if (i === edits) {
          if (full) {
            final = pixels(source);
            if (!final.some(v => v)) throw Error('Empty reference frame');
          } else {
            const diff = differences(pixels(source), final);
            finalDiff = diff.count;
            finalMax = diff.max;
          }
        }
      }
      const firstMs = times.shift();
      times.sort((a,b) => a-b);
      return {
        mode: size || 'full', firstMs, medianMs: (times[9] + times[10]) / 2,
        p95Ms: times[Math.ceil(times.length * .95) - 1], maxMs: times.at(-1),
        tilesPerEdit: grid ? touched / edits : null, strokesPerEdit: grid ? replayed / edits : null,
        firstPreviewDiff, previewDiff, previewMax, finalDiff, finalMax
      };
    } finally {
      grid?.dispose();
      if (full) full.width = 0;
      view.width = 0;
    }
  }
  return { browser: navigator.userAgent, w, h, zoom, edits, results: [0, 64, 128, 256].map(measure) };
}

async function main() {
  const binary = process.env.CHROME_PATH || [
    path.join(process.env.PROGRAMFILES || '', 'Google/Chrome/Application/chrome.exe'),
    path.join(process.env.LOCALAPPDATA || '', 'Google/Chrome/Application/chrome.exe'),
    '/usr/bin/chromium', '/usr/bin/google-chrome'
  ].find(file => fs.existsSync(file));
  if (!binary) throw Error('Set CHROME_PATH to Chrome or Chromium');
  const js = buildSync({
    stdin: {
      resolveDir: path.resolve(__dirname, '..'),
      contents: `
        import { TileProjection } from './src/tiles/projection';
        import { presentProjection } from './src/tiles/presentation';
        import { renderFrameToCanvas } from './src/utils/frameRenderer';
        import { fixture, mark } from './scripts/tiles/fixture';
        try {
          const result = (${exercise.toString()})({ TileProjection, presentProjection, renderFrameToCanvas, fixture, mark });
          document.body.textContent = JSON.stringify(result);
        } catch (error) { document.body.textContent = String(error.stack); }
      `
    }, bundle: true, write: false, platform: 'browser'
  }).outputFiles[0].contents;
  const server = http.createServer((req, res) => {
    if (req.url === '/qa.js') {
      res.setHeader('Content-Type', 'text/javascript');
      res.end(js);
    } else res.end('<!doctype html><body><script src="/qa.js"></script></body>');
  });
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'cs-tile75-'));
  try {
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    });
    const { stdout } = await promisify(execFile)(binary, [
      '--headless', '--no-first-run', '--disable-extensions', '--disable-background-networking',
      '--user-data-dir=' + profile, '--dump-dom', 'http://127.0.0.1:' + server.address().port
    ], { windowsHide: true, timeout: 120000, maxBuffer: 4194304 });
    const body = stdout.match(/<body>([\s\S]*?)<\/body>/)?.[1];
    if (!body?.startsWith('{')) throw Error(body || 'No browser report');
    const report = JSON.parse(body);
    console.log(JSON.stringify(report, null, 2));
    if (report.results.some(row => row.previewDiff || row.finalDiff)) process.exitCode = 1;
  } finally {
    server.close();
    fs.rmSync(profile, { recursive: true, force: true, maxRetries: 4 });
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
