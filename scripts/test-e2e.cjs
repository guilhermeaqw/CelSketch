const testReference = require('./e2e/reference.cjs');
const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('path');
const fs = require('fs');
const editorScenario = require('./e2e/editor.cjs');
const { completeReport } = require('./e2e/report.cjs');

const rootDir = path.resolve(__dirname, '..');
const distHtml = path.join(rootDir, 'dist', 'index.html');
const preloadJs = path.join(rootDir, 'dist-electron', 'preload.js');
const reportPath = process.env.CELSKETCH_TEST_REPORT || path.join(rootDir, 'test-report.json');

app.on('window-all-closed', () => {
  // Keep alive while switching test windows
});

// Minimal IPC stubs so the renderer boots cleanly in headless test mode
let requestedScene;
ipcMain.handle('launcher:launchEditor', (_event, opts) => { requestedScene = opts.action; return {ok:true}; });
ipcMain.handle('launcher:takeAction', () => requestedScene ?? null);
ipcMain.handle('file:getLaunchFile', () => null);
ipcMain.handle('ref:listRecentProjects', () => []);
ipcMain.handle('monitor:sample', () => ({ cpu: 1, gpu: 1, ram: 100, totalRam: 8192, availableRam: 4096, accelerated: true }));
ipcMain.handle('file:listRecoveries', () => []);
ipcMain.handle('file:checkRecovery', () => ({ exists: false }));
let offerUpdate = false;
let installedVersion = '1.9.3';
let editorRunning = false;
let downloadCount = 0;
const installRequests = [];
ipcMain.handle('app:getInfo', () => ({ version: installedVersion, installMode: 'installed', platform: process.platform, editorOpen: editorRunning }));
const launcherPrefs={autoLaunchIfUpToDate:false,autoUpdate:false};
ipcMain.handle('launcher:getPrefs', () => launcherPrefs);
ipcMain.handle('launcher:setPrefs', (_e, p) => Object.assign(launcherPrefs,p));
ipcMain.handle('updater:check', () => ({
  updateAvailable: offerUpdate, currentVersion: installedVersion, latestVersion: offerUpdate ? '1.9.4' : installedVersion,
  installMode: 'installed', assetUrl: 'https://example.invalid/test.asar', assetName: 'test.asar', assetSha256: '1'.repeat(64)
}));
ipcMain.handle('updater:download', () => {
  editorRunning = true; // Editor opened during the transfer.
  downloadCount++;
  return { ok: true, filePath: 'test.asar', sha256Verified: true };
});
ipcMain.handle('updater:install', (_event, args) => {
  installRequests.push(args);
  return { ok: true };
});
ipcMain.handle('updater:getLastCheck', () => null);
ipcMain.handle('window:setDirty', () => {});
ipcMain.handle('system:listFonts', () => ['Segoe UI', 'Arial']);
let sharedBoard = null;
let lastSavedPayload = null;
const copies=[];
let projectPicked = false;
ipcMain.handle('file:pickSaveTarget', () => {
  // First pick is the Ctrl+S project save; later Salvar como picks walk the
  // still formats in order so the report can verify each signature.
  if (!projectPicked) {
    projectPicked = true;
    return { filePath: 'C:/Temp/test_scene.celsketch', format: 'project' };
  }
  const format = ['png', 'jpeg', 'psd'][copies.length] || 'project';
  return { filePath: 'C:/Temp/test_scene.' + (format === 'project' ? 'celsketch' : format), format };
});
ipcMain.handle('file:saveBinaryCopy', (event, file, bytes) => {
  const data = Buffer.from(bytes);
  copies.push(file.endsWith('.psd') && data.toString('ascii', 0, 4) === '8BPS' ? 'psd' : 'invalid');
  void event.sender.executeJavaScript('window.qaCopiesDone = ' + copies.length);
  return { ok: true };
});
ipcMain.handle('file:saveImageCopy', (event,file,url)=>{
  const bytes=Buffer.from(url.split(',')[1],'base64');
  copies.push(file.endsWith('.png') && bytes.readUInt32BE()===0x89504e47?'png':
    file.endsWith('.jpeg') && bytes.readUInt16BE()===0xffd8?'jpeg':'invalid');
  void event.sender.executeJavaScript('window.qaCopiesDone = ' + copies.length);
  return {ok:true};
});
let lastAutoSavePath = null;
let lastExportedGifBytes = null;
ipcMain.handle('file:saveProject', (_e, { content }) => {
  lastSavedPayload = content;
  return { canceled: false, filePath: 'C:\\Temp\\test_scene.celsketch' };
});
ipcMain.handle('file:openProjectByPath', () => ({ canceled: true }));
ipcMain.handle('file:saveBinaryFile', (_e, { defaultName, bytes }) => {
  if (/\.gif$/i.test(defaultName || '')) {
    lastExportedGifBytes = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || []);
  }
  return { canceled: false, filePath: `C:\\Temp\\${defaultName || 'out.bin'}` };
});
ipcMain.handle('file:autoSave', (_e, { currentPath }) => {
  lastAutoSavePath = currentPath || null;
  return { ok: true, filePath: currentPath || 'recovery.celsketch', savedToProject: Boolean(currentPath) };
});
ipcMain.handle('ref:openPopout',()=>({ok:false}));
ipcMain.handle('ref:getBoardState', () => sharedBoard);
ipcMain.handle('ref:setBoardState', (_e, j) => {
  sharedBoard = j;
  return { ok: true };
});
ipcMain.handle('ref:pickColor', () => ({ ok: true }));
ipcMain.handle('ref:setAlwaysOnTop', () => ({ ok: true }));
ipcMain.handle('ref:setWindowOpacity', () => ({ ok: true }));

function createTestWin(w = 1366, h = 820) {
  return new BrowserWindow({
    width: w,
    height: h,
    show: false,
    webPreferences: {
      preload: preloadJs,
      backgroundThrottling: false,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });
}

app.whenReady().then(async () => {
  const report = {
    ok: false,
    launcher: {},
    editor: {},
    webglBenchmark: {},
    reference: {},
    errors: []
  };

  try {
    // 1. Launcher window and update flow
    const launcherWin = createTestWin(780, 520);
    launcherWin.webContents.on('console-message', (_ev, level, msg) => {
      if (level >= 3) report.errors.push(`LAUNCHER: ${msg}`);
    });
    await launcherWin.loadFile(distHtml, { query: { mode: 'launcher' } });
    await new Promise((r) => setTimeout(r, 600));
    report.launcher = await launcherWin.webContents.executeJavaScript(`
      (() => ({
        hasTitle: document.body.innerText.includes('CelSketch'),
        hasOpenBtn: Boolean(document.querySelector('[data-launcher-open-btn]') && document.querySelector('[data-welcome-open]')),
        hasHeroCard: Boolean(document.querySelector('[data-launcher-hero="true"]')),
        hasTabs: Boolean(document.querySelector('[data-launcher-tab="general"]') && document.querySelector('[data-launcher-tab="news"]'))
      }))()
    `);
    const waitUntil = async (condition) => {
      for (let i = 0; i < 100; i++) {
        if (await condition()) return;
        await new Promise(resolve => setTimeout(resolve, 80));
      }
      throw new Error('Launcher state timed out');
    };
    const clickLauncher = async selector => {
      const target = 'document.querySelector(' + JSON.stringify(selector) + ')';
      await waitUntil(() => launcherWin.webContents.executeJavaScript('!!' + target));
      await launcherWin.webContents.executeJavaScript(target + '.click()');
    };
    await clickLauncher('.activity-summary');
    await waitUntil(() => launcherWin.webContents.executeJavaScript(
      "document.querySelectorAll('.activity-summary strong').length===3 && !!document.querySelector('.activity-dialog:modal .activity-week') && !document.querySelector('[data-launcher-tab=activity]')"));
    await clickLauncher('.activity-heading button');
    await waitUntil(() => launcherWin.webContents.executeJavaScript("!document.querySelector('.activity-dialog[open]')"));
    await clickLauncher('[data-welcome-new]');
    await clickLauncher('.project-form footer button[type=button]');
    if (requestedScene || await launcherWin.webContents.executeJavaScript("!!document.querySelector('.project-form')")) {
      throw new Error('Cancelar deve manter o launcher na biblioteca');
    }
    await clickLauncher('[data-welcome-new]');
    if (requestedScene) throw new Error('Editor abriu antes de confirmar');
    await clickLauncher('[data-new-project-create]');
    if (requestedScene?.width !== 1920 || requestedScene?.height !== 1080) throw new Error('Configuração de projeto perdida');
    requestedScene = null;
    offerUpdate = false;
    editorRunning = false;
    await launcherWin.loadFile(distHtml, { query: { mode: 'launcher' } });
    await waitUntil(()=>launcherWin.webContents.executeJavaScript("document.querySelector('.library-status[data-compact=true] .version-ok')?.textContent.includes('Atualizado')"));
    offerUpdate = true;
    await launcherWin.webContents.executeJavaScript(`(()=>{
      const now=Date.now;
      Date.now=()=>now()+61000;
      window.dispatchEvent(new Event('focus'));
      Date.now=now;
    })()`);
    await waitUntil(()=>launcherWin.webContents.executeJavaScript("!!document.querySelector('[data-update-later]')"));
    await clickLauncher('[data-update-later]');
    if(downloadCount || installRequests.length)throw Error('Download sem consentimento');
    await clickLauncher('button[title="Verificar atualizações"]');
    await waitUntil(()=>launcherWin.webContents.executeJavaScript("!!document.querySelector('[data-update-accept]')"));
    await clickLauncher('[data-update-accept]');
    await waitUntil(() => launcherWin.webContents.executeJavaScript(
      "document.querySelector('[data-launcher-hero] [role=status]')?.textContent.includes('ao fechar o editor')"
    ));
    if (downloadCount !== 1 || installRequests.length) throw new Error('Update interrupted the editor');
    editorRunning = false;
    await waitUntil(() => launcherWin.webContents.executeJavaScript(
      "document.querySelector('dialog.cs-update[open]')?.innerText.includes('Atualização pronta')"
    ));
    if (installRequests.length) throw new Error('Restart notice skipped');
    await waitUntil(() => installRequests.length > 0);
    if (installRequests.length !== 1 || !installRequests[0].automatic || installRequests[0].filePath !== 'test.asar') {
      throw new Error('Expected one automatic installation after editor close');
    }
    report.launcher.automaticUpdate = true;
    offerUpdate=false;
    await launcherWin.loadFile(distHtml,{query:{mode:'launcher'}});
    await waitUntil(()=>launcherWin.webContents.executeJavaScript("document.querySelector('.library-status[data-compact=true] .version-ok')?.textContent.includes('Atualizado')"));
    await clickLauncher('[data-auto-update]');
    await waitUntil(()=>launcherPrefs.autoUpdate);
    offerUpdate=true;
    await launcherWin.webContents.executeJavaScript("(()=>{const now=Date.now;Date.now=()=>now()+61000;window.dispatchEvent(new Event('focus'));Date.now=now;})()");
    await waitUntil(()=>downloadCount===2);
    if(await launcherWin.webContents.executeJavaScript("!!document.querySelector('[data-update-accept]')"))throw Error('Automatic update prompted');
    await new Promise(resolve=>setTimeout(resolve,2400));
    if(installRequests.length!==1)throw Error('Editor interrupted');
    editorRunning=false;
    await waitUntil(()=>installRequests.length===2);
    report.launcher.backgroundUpdate=true;
    offerUpdate = false;
    installedVersion = '1.9.4';
    await launcherWin.loadFile(distHtml, { query: { mode: 'launcher' } });
    await waitUntil(() => launcherWin.webContents.executeJavaScript(
      "document.body.innerText.includes('CelSketch atualizado para a versão 1.9.4')"
    ));
    launcherWin.destroy();

    // 2. Editor Window + Lazy Modals + WebGL2 GPU Post-Process check
    const editorWin = createTestWin(1366, 820);
    editorWin.webContents.on('console-message', (_ev, level, msg) => {
      if (level >= 3) report.errors.push(`EDITOR: ${msg}`);
    });
    await editorWin.loadFile(distHtml);
    await new Promise((r) => setTimeout(r, 900));

    report.editor = await editorWin.webContents.executeJavaScript(editorScenario);

    // Measure WebGL2 context availability inside Chromium 130
    report.webglBenchmark = await editorWin.webContents.executeJavaScript(`
      (() => {
        const c = document.createElement('canvas');
        c.width = 1920; c.height = 1080;
        const gl = c.getContext('webgl2');
        const hasWebGL2 = Boolean(gl);
        let renderer = 'none';
        if (gl) {
          const dbg = gl.getExtension('WEBGL_debug_renderer_info');
          renderer = dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
        }
        return { hasWebGL2, renderer };
      })()
    `);
    editorWin.destroy();
    // Reset stub IPC sharedBoard so standalone Reference Window test starts cleanly with 0 items
    sharedBoard = null;

    await testReference(createTestWin, distHtml, report);
    completeReport(report, { lastSavedPayload, lastExportedGifBytes, copies });
  } catch (err) {
    report.errors.push(String(err && err.stack ? err.stack : err));
  }

  fs.writeFileSync(reportPath, JSON.stringify(report, null, 2), 'utf-8');
  app.exit(report.ok ? 0 : 1);
});
