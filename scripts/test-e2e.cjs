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
ipcMain.handle('file:pickSaveTarget', (_,name,imageOnly)=>{
  const format=imageOnly?(copies.length?'jpeg':'png'):'project';
  return {filePath:'C:/Temp/test_scene.'+(imageOnly?format:'celsketch'),format};
});
ipcMain.handle('file:saveImageCopy', (_,file,url)=>{
  const bytes=Buffer.from(url.split(',')[1],'base64');
  copies.push(file.endsWith('.png') && bytes.readUInt32BE()===0x89504e47?'png':
    file.endsWith('.jpeg') && bytes.readUInt16BE()===0xffd8?'jpeg':'invalid');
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
    const clickLauncher = selector => launcherWin.webContents.executeJavaScript(
      `document.querySelector(${JSON.stringify(selector)}).click()`
    );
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
    const waitUntil = async (condition) => {
      for (let i = 0; i < 100; i++) {
        if (await condition()) return;
        await new Promise(resolve => setTimeout(resolve, 80));
      }
      throw new Error('Launcher update state timed out');
    };
    await waitUntil(()=>launcherWin.webContents.executeJavaScript("document.querySelector('.launcher-status h2')?.textContent.includes('está atualizado')"));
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
    await waitUntil(()=>launcherWin.webContents.executeJavaScript("document.querySelector('.launcher-status h2')?.textContent.includes('está atualizado')"));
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

    // 3. Standalone Multi-Monitor Reference Window (?mode=reference)
    const refWin = createTestWin(600, 640);
    refWin.webContents.on('console-message', (_ev, level, msg) => {
      if (level >= 3) report.errors.push(`REF: ${msg}`);
    });
    await refWin.loadFile(distHtml, { query: { mode: 'reference' } });
    await new Promise((r) => setTimeout(r, 700));

    report.reference = await refWin.webContents.executeJavaScript(`
      (async () => {
        const sleep = (ms) => new Promise(r => setTimeout(r, ms));
        const hasImageDecoder = typeof window.ImageDecoder === 'function';
        const gifBytes = new Uint8Array([
          0x47,0x49,0x46,0x38,0x39,0x61,
          0x02,0x00,0x02,0x00, 0x80,0x00,0x00,
          0xff,0x00,0x00, 0x00,0x00,0xff,
          0x21,0xff,0x0b, 0x4e,0x45,0x54,0x53,0x43,0x41,0x50,0x45,0x32,0x2e,0x30, 0x03,0x01,0x00,0x00,0x00,
          0x21,0xf9,0x04, 0x04,0x0a,0x00,0x00,0x00,
          0x2c, 0x00,0x00,0x00,0x00, 0x02,0x00,0x02,0x00, 0x00,
          0x02, 0x02, 0x44, 0x01, 0x00,
          0x21,0xf9,0x04, 0x04,0x0a,0x00,0x00,0x00,
          0x2c, 0x00,0x00,0x00,0x00, 0x02,0x00,0x02,0x00, 0x00,
          0x02, 0x02, 0x4c, 0x01, 0x00,
          0x3b
        ]);
        let decodedGifFrames = 0;
        if (hasImageDecoder) {
          const dec = new window.ImageDecoder({ data: gifBytes, type: 'image/gif' });
          await dec.tracks.ready;
          decodedGifFrames = dec.tracks.selectedTrack.frameCount;
          dec.close();
        }

        const addTextBtn = document.querySelector('button[title="Adicionar Nota de Texto"]');
        addTextBtn && addTextBtn.click();
        await sleep(100);
        const ta1 = document.querySelector('textarea');
        if (ta1) ta1.blur();
        await sleep(80);
        addTextBtn && addTextBtn.click();
        await sleep(100);
        const ta2 = document.querySelector('textarea');
        if (ta2) ta2.blur();
        await sleep(80);

        const host = document.querySelector('[data-ref-window]');
        host && host.focus();
        await sleep(60);

        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', ctrlKey: true, bubbles: true }));
        await sleep(100);
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'g', ctrlKey: true, bubbles: true }));
        await sleep(150);
        const groupCreated = document.body.innerText.includes('Grupo 1 (2)');

        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'c', ctrlKey: true, bubbles: true }));
        await sleep(100);
        window.dispatchEvent(new Event('paste', { bubbles: true, cancelable: true }));
        await sleep(150);
        const groupDuplicated = document.body.innerText.includes('Grupo 1 (cópia) (2)');

        // v1.7.0: ReferenceWindow F1 Flip + Rotation handle + ] / Shift+R shortcuts!
        const hasRotateHandle = Boolean(document.querySelector('[data-ref-rotate-handle="true"]'));
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'F1', bubbles: true }));
        await sleep(100);
        const flippedWithF1 = Boolean(document.querySelector('[data-ref-item][data-flipx="true"]'));
        window.dispatchEvent(new KeyboardEvent('keydown', { key: ']', code: 'BracketRight', bubbles: true }));
        await sleep(100);
        const rotated15 = Boolean(document.querySelector('[data-ref-item][data-rotation="15"]'));
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'R', shiftKey: true, bubbles: true }));
        await sleep(100);
        const resetRot0 = !document.querySelector('[data-ref-item][data-rotation="15"]');

        return {
          rendered: Boolean(host),
          hasImageDecoder,
          decodedGifFrames,
          groupCreated,
          groupDuplicated,
          hasRotateHandle,
          flippedWithF1,
          rotated15,
          resetRot0
        };
      })()
    `);
    refWin.destroy();

    completeReport(report, { lastSavedPayload, lastExportedGifBytes, copies });
  } catch (err) {
    report.errors.push(String(err && err.stack ? err.stack : err));
  }

  fs.writeFileSync(reportPath, JSON.stringify(report, null, 2), 'utf-8');
  app.exit(report.ok ? 0 : 1);
});
