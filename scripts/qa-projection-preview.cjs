/* Run with node scripts/qa-projection-preview.cjs. No installed app or dist needed. */
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawnSync } = require('node:child_process');

if (!process.versions.electron) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'cel-preview-'));
  try {
    const env = { ...process.env };
    delete env.ELECTRON_RUN_AS_NODE;
    const result = spawnSync(require('electron'), [__filename, '--user-data-dir=' + profile],
      { env, stdio: 'inherit', timeout: 60000 });
    if (result.error) throw result.error;
    process.exitCode = result.status ?? 1;
  } finally {
    fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
  }
} else {
  const { app, BrowserWindow } = require('electron');
  app.whenReady().then(async () => {
    const win = new BrowserWindow({ show: false, webPreferences: { backgroundThrottling: false } });
    const { outputFiles } = await require('esbuild').build({
      entryPoints: [path.join(__dirname, 'projection-preview.browser.js')],
      bundle: true, write: false, format: 'iife', globalName: 'previewQA',
      loader: { '.css':'empty', '.png':'dataurl', '.svg':'dataurl' },
      define: { 'process.env.NODE_ENV': '"production"' }
    });
    await win.loadFile(path.join(__dirname, '../package.json'));
    const report = await win.webContents.executeJavaScript(outputFiles[0].text + '\npreviewQA.run()');
    console.log('Electron', process.versions.electron, process.platform, os.cpus()[0]?.model);
    console.log(JSON.stringify(report, null, 2));
    app.exit(report.failures.length ? 1 : 0);
  }).catch(error => { console.error(error); app.exit(1); });
}
