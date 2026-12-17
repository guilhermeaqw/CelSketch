// node scripts/qa-kuro75.cjs — isolated Canvas 2D comparison, no app build.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { execFileSync } = require('node:child_process');
const { build } = require('esbuild');

function compare(factory, original, long) {
  const head = original();
  const live = factory();
  const full = factory();
  const { graph } = live.dryGraph('node_kuro');
  const linear = [1/3, 2/3];
  const inputs = [linear, linear, linear];
  const pressureMapping = {
    size: linear, opacity: linear, seed: 417,
    sizeCode: live.compileProgram(graph, graph.outputs[0], inputs),
    inkCode: live.compileProgram(graph, graph.outputs[1], inputs)
  };
  if (!pressureMapping.sizeCode || !pressureMapping.inkCode) throw Error('Missing Kuro programs');
  const w = 480, h = 288;
  function surface() {
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    return canvas.getContext('2d');
  }
  const targets = [surface(), surface(), surface(), surface()];
  const reader = surface();
  function pixels(ctx) {
    if (ctx.isContextLost() || reader.isContextLost()) throw Error('Canvas lost');
    reader.globalCompositeOperation = 'copy';
    reader.drawImage(ctx.canvas, 0, 0);
    return reader.getImageData(0, 0, w, h).data;
  }
  function sample(i, crossing, constant) {
    const t = i * Math.PI / 72;
    return {
      x: crossing ? 240 + 189 * Math.sin(t) : 21 + i * 1.8,
      y: crossing ? 144 + 109 * Math.sin(2*t) : 136 + 75 * Math.cos(t),
      pressure: constant ? 0.55 : i % 41 === 0 ? 1 : 0.49 + 0.48 * Math.sin(i / 11),
      elapsedMs: i * 8
    };
  }
  const cases = [
    ['constant', 1, 8, false, true],
    ['pressure', 1, 28, false, false],
    ['opacity', 0.34, 28, false, false],
    ['crossing', 1, 9, true, false],
    ['crossing-alpha', 0.42, 32, true, false]
  ];
  function draw(api, ctx, stroke, preview) {
    ctx.clearRect(0, 0, w, h);
    api.renderStroke(ctx, stroke, undefined, 1, preview);
  }
  function stats() {
    return { samples: 0, differing: 0, pixels: 0, over2: 0, max: 0, worst: 0, alphaMax: 0 };
  }
  function diff(stats, a, b, n) {
    let count = 0, visible = 0;
    for (let i = 0; i < a.length; i += 4) {
      const alpha = Math.abs(a[i+3] - b[i+3]);
      const delta = Math.max(alpha, Math.abs(a[i] - b[i]),
        Math.abs(a[i+1] - b[i+1]), Math.abs(a[i+2] - b[i+2]));
      if (a[i+3]) visible++;
      if (!delta) continue;
      count++;
      if (delta > 2) stats.over2++;
      stats.max = Math.max(stats.max, delta);
      stats.alphaMax = Math.max(stats.alphaMax, alpha);
    }
    if (!visible) throw Error('Empty preview at ' + n);
    stats.samples++;
    if (count) stats.differing++;
    stats.pixels += count;
    if (count > stats.worst) {
      stats.worst = count;
      stats.at = n;
    }
  }
  function measure([id, opacity, size, crossing, constant]) {
    const stroke = { id, opacity, size, tool: 'brush', preset: 'node_kuro', color: '#662ab8',
      minSizeRatio: 0.015, smoothEdges: true, smoothing: 42, pressureMapping, points: [] };
    const originalFresh = stats(), freshLive = stats(), committed = stats(), previousLive = stats();
    const steps = new Set([1, 2, 8, 24, 48, 49, 50, 51, 63, 72, 73, 96, 120, 144, 145, 180, 216, 240]);
    for (let n = 1; n <= 240; n++) {
      stroke.points.push(sample(n-1, crossing, constant));
      draw(live, targets[0], stroke, true);
      draw(head, targets[3], stroke, true);
      if (!steps.has(n)) continue;
      // Fresh module scope guarantees no shared pressure texture or previous prefix.
      draw(factory(), targets[1], stroke, true);
      draw(full, targets[2], stroke, false);
      const actual = pixels(targets[0]);
      diff(previousLive, actual, pixels(targets[3]), n);
      const fresh=pixels(targets[1]);
      diff(freshLive, actual, fresh, n);
      draw(original(), targets[1], stroke, true);
      diff(originalFresh, fresh, pixels(targets[1]), n);
      diff(committed, actual, pixels(targets[2]), n);
    }
    return { id, originalFresh, previousLive, freshLive, committed };
  }
  if (long) {
    const points = Array.from({ length: 3200 }, (_, i) => sample(i, true, false));
    const times = [[], []], heaps = [[], []];
    const previousLive = stats();
    for (let round = 0; round < 6; round++) {
      const stroke = { id: 'long', tool: 'brush', preset: 'node_kuro', color: '#662ab8',
        size: 28, opacity: .42, smoothEdges: true, minSizeRatio: .015,
        smoothing: 75, pressureMapping, points: points.slice(0, 3195) };
      for (let i = 3195; i < points.length; i++) {
        stroke.points.push(points[i]);
        for (const index of (i + round) % 2 ? [1,0] : [0,1]) {
          const ctx = targets[index];
          const start = performance.now();
          draw(index ? head : live, ctx, stroke, true);
          ctx.getImageData(240, 144, 1, 1);
          if (round && i > 3195) {
            times[index].push(performance.now() - start);
            heaps[index].push(performance.memory.usedJSHeapSize);
          }
        }
        if (!round) diff(previousLive, pixels(targets[0]), pixels(targets[1]), i);
      }
    }
    function summary(index) {
      const ms = times[index].sort((a,b) => a-b);
      return { n: ms.length, p50: ms[Math.floor(ms.length/2)],
        p95: ms[Math.ceil(.95*ms.length)-1], max: ms.at(-1) };
    }
    return { previousLive, live: summary(0), head: summary(1),
      sharedHeapPeakMiB: Math.max(...heaps.flat()) / 1048576 };
  }
  const results = cases.map(measure);
  // Alternate equal batches after warmup. Read one pixel per batch to include completion.
  const points = Array.from({ length: 600 }, (_, i) => sample(i, true, false));
  const times = [[], [], []];
  for (let round = 0; round < 5; round++) {
    for (const index of round % 2 ? [2,1,0] : [0,1,2]) {
      if(index===1)continue;
      const ctx = targets[index];
      const api = [live, full, head][index];
      const stroke = { id: 'time-' + round, tool: 'brush', preset: 'node_kuro', color: '#662ab8',
        size: 28, opacity: 0.42, smoothEdges: true, minSizeRatio: 0.015,
        smoothing: 42, pressureMapping, points: [] };
      const start = performance.now();
      for (const point of points) {
        stroke.points.push(point);
        draw(api, ctx, stroke, index !== 1);
      }
      ctx.getImageData(240, 144, 1, 1);
      if (round) times[index].push(+(performance.now() - start).toFixed(2));
    }
  }
  function timing(ms) {
    const sorted = [...ms].sort((a,b) => a-b);
    return { ms, medianMs: (sorted[1] + sorted[2])/2 };
  }
  return { results, updates: points.length, live: timing(times[0]), head: timing(times[2]) };
}

async function run() {
  const executable = [
    process.env.CHROME_PATH,
    path.join(process.env.ProgramFiles || '', 'Google/Chrome/Application/chrome.exe'),
    path.join(process.env['ProgramFiles(x86)'] || '', 'Microsoft/Edge/Application/msedge.exe'),
    '/usr/bin/google-chrome', '/usr/bin/chromium'
  ].find(file => file && fs.existsSync(file));
  if (!executable) throw Error('Set CHROME_PATH');
  const root = path.resolve(__dirname, '..');
  const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' });
  const long = process.argv.includes('--long');
  const revision = git('rev-parse', long ? 'HEAD' : '9877fd8').trim();
  const snapshot = { name: 'head', setup(builder) {
    builder.onLoad({ filter: /\.ts$/ }, args => {
      const name = path.relative(root, args.path).split(path.sep).join('/');
      if (long && !['src/utils/kuroPreview.ts', 'src/utils/brushGeometry.ts'].includes(name)) return;
      return { loader: 'ts', contents: git('show', revision + ':' + name) };
    });
  }};
  const bundle = async plugins => (await build({
    plugins,
    stdin: { resolveDir: path.resolve(__dirname, '../src/utils'), contents: `
      export { renderStroke } from './strokePainter';
      export { dryGraph } from './dryBrushes';
      export { compileProgram } from './brushProgram';
    ` },
    bundle: true, write: false, format: 'iife', globalName: 'api', platform: 'browser'
  })).outputFiles[0].text;
  const experiment = { name:'long-preview', setup(builder) {
    builder.onResolve({filter:/\/kuroPreview$/}, () => ({path:path.join(__dirname,'kuroExperiment.ts')}));
  }};
  const [source, baseline] = await Promise.all([bundle(long ? [experiment] : []), bundle([snapshot])]);
  console.log(revision);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qa-kuro75-'));
  try {
    const html = path.join(dir, 'index.html');
    fs.writeFileSync(html, '<!doctype html><body><script src="run.js"></script>');
    fs.writeFileSync(path.join(dir, 'run.js'), `
      function factory() { ${source}\n return api; }
      function original() { ${baseline}\n return api; }
      try {
        document.title = encodeURIComponent(JSON.stringify((${compare})(factory, original, ${long})));
      } catch (err) {
        document.title = encodeURIComponent(JSON.stringify({ error: err.stack }));
      }`);
    const dom = execFileSync(executable, [
      '--headless=new', '--enable-precise-memory-info', '--enable-gpu', '--no-first-run', '--disable-extensions',
      '--user-data-dir=' + path.join(dir, 'profile'), '--dump-dom', pathToFileURL(html).href
    ], { encoding: 'utf8', windowsHide: true, timeout: 240000 });
    const title = dom.match(/<title>([^<]+)<\/title>/);
    if (!title) throw Error('No comparison report');
    const report = JSON.parse(decodeURIComponent(title[1]));
    if (report.error) throw Error(report.error);
    console.log(JSON.stringify(report));
    // Live ink deliberately reduces texture resolution. Report final deltas separately.
    if (long ? report.previousLive.pixels : report.results.some(row => row.previousLive.pixels || row.originalFresh.pixels)) process.exitCode = 1;
  } finally {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  }
}
run();
