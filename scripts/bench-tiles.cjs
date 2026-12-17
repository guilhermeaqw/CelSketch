// node scripts/bench-tiles.cjs [reference|shared|tiles|adaptive|verify] [size]
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const timeout = 180_000;

function launch(args) {
  const [mode = 'reference', rawSize = '128'] = args;
  const size = Number(rawSize);
  if (args.length > 2 || !['reference', 'shared', 'tiles', 'adaptive', 'verify'].includes(mode) ||
      !Number.isSafeInteger(size) || size <= 0) {
    throw new Error('Usage: node scripts/bench-tiles.cjs [reference|shared|tiles|adaptive|verify] [positive integer]');
  }

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'celsketch-tiles-'));
  try {
    require('esbuild').buildSync({
      stdin: {
        resolveDir: __dirname,
        contents: "import { run } from './tiles/run.ts'; window.run = run;"
      },
      bundle: true,
      platform: 'browser',
      format: 'iife',
      jsx: 'automatic',
      define: { 'process.env.NODE_ENV': '"production"', 'import.meta.env.DEV': 'false' },
      outfile: path.join(dir, 'bench.js')
    });
    fs.writeFileSync(path.join(dir, 'index.html'),
      '<!doctype html><meta charset="utf-8"><body><script src="bench.js"></script></body>');

    // Keep Chromium diagnostics separate from the single JSON record on stdout.
    const env = { ...process.env, CELSKETCH_TILES: JSON.stringify({ dir, mode, size }) };
    delete env.ELECTRON_RUN_AS_NODE;
    const child = spawnSync(require('electron'), [__filename, '--user-data-dir=' + dir], {
      env,
      windowsHide: true,
      stdio: ['ignore', 'ignore', 'inherit'],
      timeout,
      killSignal: 'SIGKILL'
    });
    if (child.error) throw child.error;
    if (child.status !== 0) throw new Error('Electron exited with ' + (child.signal ?? child.status));
    const report = fs.readFileSync(path.join(dir, 'result.json'), 'utf8');
    process.stdout.write(report + '\n');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 150 });
  }
}

async function measure(app, BrowserWindow) {
  const { dir, mode, size } = JSON.parse(process.env.CELSKETCH_TILES);
  for (const key of ['userData', 'sessionData']) app.setPath(key, dir);
  app.commandLine.appendSwitch('force-device-scale-factor', '1');
  await app.whenReady();
  const win = new BrowserWindow({
    width: 1850,
    height: 980,
    useContentSize: true,
    show: false,
    webPreferences: {
      offscreen: true,
      backgroundThrottling: false,
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false
    }
  });
  const wc = win.webContents;
  wc.once('render-process-gone', (_, details) => {
    console.error('Tile renderer stopped:', details.reason);
    app.exit(1);
  });
  await win.loadFile(path.join(dir, 'index.html'));
  const pid = wc.getOSProcessId();
  let peakMiB = 0;
  function sample() {
    const renderer = app.getAppMetrics().find(metric => metric.pid === pid);
    const kib = renderer?.memory?.workingSetSize;
    if (!Number.isFinite(kib)) throw new Error('Renderer working set unavailable for PID ' + pid);
    peakMiB = Math.max(peakMiB, kib / 1024);
  }

  sample();
  let timer;
  try {
    const failure = new Promise((_, reject) => {
      timer = setInterval(() => {
        try {
          sample();
        } catch (error) {
          reject(error);
        }
      }, 50);
    });
    const result = await Promise.race([
      wc.executeJavaScript(`window.run(${JSON.stringify(mode)}, ${size}, ${Number(process.env.TILE_CASE)||0}, ${JSON.stringify(process.env.TILE_PREVIEW||'auto')})`),
      failure
    ]);
    sample();
    const report = { mode, size, peakMiB, result: result ?? null };
    fs.writeFileSync(path.join(dir, 'result.json'), JSON.stringify(report));
  } finally {
    clearInterval(timer);
  }
}

if (process.versions.electron) {
  const { app, BrowserWindow } = require('electron');
  measure(app, BrowserWindow).then(() => app.exit(0), error => {
    console.error(error);
    app.exit(1);
  });
} else {
  try {
    launch(process.argv.slice(2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
