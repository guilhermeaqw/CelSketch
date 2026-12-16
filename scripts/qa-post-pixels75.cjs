// node scripts/qa-post-pixels75.cjs [--check]   Set CHROME_PATH for another Chromium executable.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const { build } = require('esbuild');

const root = path.resolve(__dirname, '..');
const entry = 'src/utils/webglPostProcess.ts';
const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' });

// Bundle independently so each version owns its shaders, WebGL context and FBO cache.
async function bundle(name, revision) {
  const plugins = revision ? [{
    name: 'git-snapshot',
    setup(builder) {
      builder.onResolve({ filter: /^\./ }, args => {
        const file = path.posix.join(path.posix.dirname(args.importer), args.path);
        return { path: file.endsWith('.ts') ? file : file + '.ts', namespace: 'snapshot' };
      });
      builder.onLoad({ filter: /.*/, namespace: 'snapshot' }, args => ({
        contents: git('show', revision + ':' + args.path),
        loader: 'ts'
      }));
    }
  }] : [];
  const result = await build({
    absWorkingDir: root,
    entryPoints: ['./' + entry],
    bundle: true,
    write: false,
    platform: 'browser',
    format: 'iife',
    globalName: name,
    plugins
  });
  return result.outputFiles[0].text;
}

function compare(reference, candidate) {
  function context() {
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) throw Error('Canvas 2D unavailable');
    return ctx;
  }

  function scene(w, h, variant) {
    const ctx = context();
    ctx.canvas.width = w;
    ctx.canvas.height = h;
    ctx.scale(w, h);
    const gradient = ctx.createLinearGradient(0, 0, 1, 0.75);
    gradient.addColorStop(0, '#042156');
    gradient.addColorStop(0.6, '#eb4377');
    gradient.addColorStop(1, '#ffe091');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 1, variant ? 0.71 : 1);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(variant ? 0.72 : 0.13, 0.08, 0.12, 0.41);
    ctx.fillStyle = 'rgba(0,255,212,0.56)';
    ctx.beginPath();
    ctx.arc(0.43, 0.72, 0.24, 0, 2 * Math.PI);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 1 - 1 / h, 1 / w, 1 / h);
    return ctx.getImageData(0, 0, w, h);
  }

  function render(api, ctx, input, settings, label) {
    const { width, height } = input;
    if (ctx.canvas.width !== width) ctx.canvas.width = width;
    if (ctx.canvas.height !== height) ctx.canvas.height = height;
    ctx.putImageData(input, 0, 0);
    if (api.applyPostProcessWebGL(ctx.canvas, { ...settings }) !== true) {
      throw Error(label + ' WebGL failed');
    }
    return ctx.getImageData(0, 0, width, height).data;
  }

  function diff(a, b, input) {
    let changed = 0, pixels = 0, maxDelta = 0, first = null;
    for (let i = 0; i < a.length; i += 4) {
      let delta = 0;
      for (let c = 0; c < 4; c++) {
        delta = Math.max(delta, Math.abs(a[i+c] - b[i+c]));
        if (a[i+c] !== input.data[i+c]) changed++;
      }
      if (!delta) continue;
      pixels++;
      maxDelta = Math.max(maxDelta, delta);
      first ??= {
        x: i / 4 % input.width, y: Math.floor(i / 4 / input.width),
        head: Array.from(a.slice(i, i+4)), local: Array.from(b.slice(i, i+4))
      };
    }
    if (!changed || !a.some((v, i) => i % 4 === 3 && v)) throw Error('Invalid reference image');
    return { pixels, maxDelta, first };
  }

  const gl = document.createElement('canvas').getContext('webgl2');
  const debug = gl?.getExtension('WEBGL_debug_renderer_info');
  if (!debug) throw Error('Cannot verify WebGL2 hardware');
  const renderer = gl.getParameter(debug.UNMASKED_RENDERER_WEBGL);
  if (!renderer || /swiftshader|llvmpipe|softpipe|software|basic render|\bwarp\b/i.test(renderer)) {
    throw Error('Hardware WebGL2 required: ' + renderer);
  }
  const full = {
    enabled: true, bloomIntensity: 82, bloomRadius: 19, bloomThreshold: 146,
    motionBlur: 12, motionBlurAngle: 37, chromaticAberration: 5, vignette: 45, filmGrain: 11
  };
  const noBloom = { ...full, bloomIntensity: 0, motionBlurAngle: -62, filmGrain: 0 };
  const bloom = { ...full, motionBlur: 0, chromaticAberration: 0, vignette: 0, filmGrain: 0 };
  const cases = [];
  const left = context(), right = context();
  for (const [w,h] of [[320,180], [321,181], [97,257], [1,7], [1920,1080], [320,180]]) {
    for (const [mode, settings, variant] of [
      ['full', full, 0], ['repeat', full, 0], ['transparent', full, 1],
      ['off', noBloom, 1], ['bloom', bloom, 0], ['restore', full, 0]
    ]) {
      const input = scene(w, h, variant);
      const id = cases.length + ' ' + w + 'x' + h + ' ' + mode;
      const a = render(reference, left, input, settings, 'HEAD ' + id);
      const b = render(candidate, right, input, settings, 'local ' + id);
      cases.push({ id, ...diff(a, b, input) });
    }
  }
  return { renderer, comparisons: cases.length, failures: cases.filter(c => c.pixels) };
}

function browser() {
  const choices = [
    process.env.CHROME_PATH,
    path.join(process.env.ProgramFiles || '', 'Google/Chrome/Application/chrome.exe'),
    path.join(process.env['ProgramFiles(x86)'] || '', 'Microsoft/Edge/Application/msedge.exe'),
    '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'
  ];
  const executable = choices.find(file => file && fs.existsSync(file));
  if (!executable) throw Error('Set CHROME_PATH to Chrome or Chromium');
  return executable;
}

async function main() {
  const head = git('rev-parse', '9877fd8').trim();
  const [before, after] = await Promise.all([bundle('baseline', head), bundle('candidate')]);
  console.log({ head, localBundleSHA256: createHash('sha256').update(after).digest('hex') });
  const code = [before, after, `
    try {
      document.title = encodeURIComponent(JSON.stringify((${compare})(baseline, candidate)));
    } catch (error) {
      document.title = encodeURIComponent(JSON.stringify({ error: String(error) }));
    }
  `].join('\n');
  new Function(code); // Parse the assembled browser code without executing it in Node.
  if (process.argv.includes('--check')) return;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qa-post75-'));
  try {
    const html = path.join(dir, 'index.html');
    fs.writeFileSync(path.join(dir, 'compare.js'), code);
    fs.writeFileSync(html, '<!doctype html><body><script src="compare.js"></script>');
    const dom = execFileSync(browser(), [
      '--headless=new', '--enable-gpu', '--no-first-run', '--no-default-browser-check',
      '--user-data-dir=' + path.join(dir, 'profile'), '--dump-dom', pathToFileURL(html).href
    ], { encoding: 'utf8', windowsHide: true, timeout: 90000, maxBuffer: 4 * 1024 ** 2 });
    const title = dom.match(/<title>([^<]+)<\/title>/);
    if (!title) throw Error('Missing WebGL comparison report');
    const report = JSON.parse(decodeURIComponent(title[1]));
    if (report.error) throw Error(report.error);
    console.log(JSON.stringify(report, null, 2));
    if (report.failures.length) process.exitCode = 1;
  } finally {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  }
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
