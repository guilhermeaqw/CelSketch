const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('path');
const fs = require('fs');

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
  installMode: 'installed', assetUrl: 'https://example.invalid/test.asar', assetName: 'test.asar'
}));
ipcMain.handle('updater:download', () => {
  editorRunning = true; // Editor opened during the transfer.
  downloadCount++;
  return { ok: true, filePath: 'test.asar' };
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
    // 1. Launcher Window test (?mode=launcher) — Ankama-inspired pure-CSS 780x520 dark-navy Launcher (ZERO AI art)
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

    report.editor = await editorWin.webContents.executeJavaScript(`
      (async () => {
        const sleep = (ms) => new Promise(r => setTimeout(r, ms));
        // v1.8.3: Verify Welcome Screen has zero duplicate New/Open buttons and Warmup is in left sidebar
        const sidebar = document.querySelector('[data-welcome-sidebar="true"]');
        const welcomeCleanSidebar = Boolean(
          sidebar && document.querySelector('main h1')?.textContent === 'Biblioteca' &&
          document.querySelectorAll('[data-welcome-new="true"]').length === 1 &&
          document.querySelectorAll('[data-welcome-open="true"]').length === 1 &&
          document.querySelectorAll('[data-welcome-warmup="true"]').length === 1 &&
          sidebar.contains(document.querySelector('[data-welcome-new="true"]')) &&
          sidebar.contains(document.querySelector('[data-welcome-open="true"]')) &&
          sidebar.contains(document.querySelector('[data-welcome-warmup="true"]'))
        );
        const btns = Array.from(document.querySelectorAll('button'));
        const startBtn = btns.find(b => /Novo Projeto|Criar/i.test(b.textContent || ''));
        if (startBtn) {
          startBtn.click();
          await sleep(400);
        }
        const newProjectModalOpened = Boolean(document.querySelector('[data-new-project-modal="true"]'));
        const form = document.querySelector('.project-form');
        if (!form || form.querySelector('[data-new-project-fps], [data-new-project-frames], details[open]')) throw new Error('Expected compact new project form');
        const format = form.querySelector('select');
        format.value = 'reels';
        format.dispatchEvent(new Event('change', { bubbles: true }));
        await sleep(40);
        if (form.querySelector('[data-new-project-height]').value !== '1920') throw new Error('Preset dimensions');
        format.value = 'fhd-24';
        format.dispatchEvent(new Event('change', { bubbles: true }));
        await sleep(40);
        if (document.querySelectorAll('.menu-btn').length === 0) {
          const b2 = document.querySelector('[data-new-project-create="true"]') || Array.from(document.querySelectorAll('button')).find(b => /Criar Cena|Criar/i.test(b.textContent || ''));
          if (b2) { b2.click(); await sleep(400); }
        }

        const workspaceMenu = async (text, category = null) => {
          document.querySelector(category ? '[data-action=view]' : '[data-action=layout]').click();
          await sleep(80);
          if (category) {
            const branch = Array.from(document.querySelectorAll('.dropdown-item')).find(el => el.textContent.includes(category));
            if (!branch) throw Error('Submenu ausente: ' + category);
            branch.click();
            await sleep(80);
          }
          const item = Array.from(document.querySelectorAll('.dropdown-item')).find(el => el.textContent.includes(text));
          if (!item) throw Error('Comando ausente: ' + text);
          item.click();
          await sleep(100);
        };
        if (!document.querySelector('.illustration-shelf') || document.querySelector('.top-toolbar, .timeline-pane')) throw Error('Layout inicial de ilustração');
        for (const label of ['Arquivo','Editar','Exibir','Inserir','Filtros','Opções']) {
          const button = Array.from(document.querySelectorAll('.menu-btn')).find(el=>el.textContent.trim()===label);
          button.click(); await sleep(90);
          const categories = [...button.parentElement.querySelectorAll('.dropdown-item')];
          if (!categories.length || categories.some(el=>el.getAttribute('aria-haspopup')!=='menu')) throw Error('Comando solto em '+label);
          if (label==='Exibir') {
            categories.find(el=>el.textContent.includes('Guias e animação')).click(); await sleep(90);
            const checks = [...button.parentElement.querySelectorAll('[role=menuitemcheckbox]')];
            if(checks.length<6 || checks.some(el=>!el.hasAttribute('aria-checked'))) throw Error('Estado das guias');
            categories.find(el=>el.textContent.includes('Navegação')).click(); await sleep(90);
            if(!button.parentElement.textContent.includes('Menu radial')) throw Error('Menu radial ausente');
          }
          button.click(); await sleep(80);
        }
        const menuLayout = document.querySelector('[data-action=view]');
        menuLayout.click(); await sleep(100);
        Array.from(document.querySelectorAll('.dropdown-item')).find(el=>el.textContent.includes('Painéis')).click();
        await sleep(100);
        for (const id of ['tools','color','recent','properties','brushes','layers','timeline','post','navigator']) {
          if (!document.querySelector('[data-panel-toggle='+id+']')) throw Error('Painel ausente '+id);
        }
        document.querySelector('[data-panel-toggle=layers]').click(); await sleep(100);
        if (document.querySelector('.illustration-shelf')) throw Error('Ocultar Camadas');
        document.querySelector('[data-panel-toggle=layers]').click(); await sleep(100);
        if (!document.querySelector('.illustration-shelf')) throw Error('Exibir Camadas');
        menuLayout.click(); await sleep(100);
        const layerRows = () => [...document.querySelectorAll('.illustration-shelf .layer-entry')];
        const onlyActiveLayer = name => {
          const rows = layerRows();
          const layer = rows[0];
          if (rows.length !== 1 || layer.dataset.active !== 'true' || layer.dataset.selected !== 'true' ||
              !layer.dataset.moveLayer || layer.querySelector('.layer-name')?.textContent !== name) {
            throw Error('Esperada uma única camada ativa e selecionada: ' + name);
          }
          return layer;
        };
        const undoLayerDeletion = async () => {
          window.dispatchEvent(new KeyboardEvent('keydown', {key:'z',ctrlKey:true,bubbles:true}));
          await sleep(180);
        };
        const background = onlyActiveLayer('Background');
        const backgroundId = background.dataset.moveLayer;
        background.querySelector('.layer-trash').click();
        await sleep(150);
        const replacement = onlyActiveLayer('Camada 1');
        if (replacement.dataset.moveLayer === backgroundId) throw Error('A última camada não foi substituída');
        await undoLayerDeletion();
        const lastLayerDeleteUndo = onlyActiveLayer('Background').dataset.moveLayer === backgroundId;
        if (!lastLayerDeleteUndo) throw Error('Desfazer não restaurou o Background original');

        // Prepare the multi-layer cases through the same controls as the user.
        for (const count of [2, 3]) {
          document.querySelector('.illustration-shelf button[title="Nova camada"]').click();
          await sleep(150);
          if (layerRows().length !== count) throw Error('Falha ao criar camada ' + count);
        }
        const trash = document.querySelector('.layer-entry[data-active=false] .layer-trash');
        const deletedId = trash.closest('.layer-entry').dataset.moveLayer;
        const hasLayer = () => [...document.querySelectorAll('.layer-entry')].some(row=>row.dataset.moveLayer===deletedId);
        trash.click(); await sleep(150);
        if(hasLayer()) throw Error('Exclusão pela linha');
        await undoLayerDeletion();
        if(!hasLayer() || layerRows().length !== 3) throw Error('Desfazer exclusão pela linha');
        const originalLayer = document.querySelector('.layer-entry[data-active=true] button:last-child');
        const row = document.querySelector('.layer-entry[data-active=false] button:last-child');
        row.click(); await sleep(220);
        if(row.getAttribute('aria-pressed') !== 'true' || !document.querySelector('.layer-highlight')) throw Error('Seleção de camada');
        originalLayer.dispatchEvent(new MouseEvent('click', {ctrlKey:true, bubbles:true}));
        await sleep(80);
        if (document.querySelectorAll('.layer-entry[data-selected=true]').length !== 2) throw Error('Seleção múltipla');
        const layerOptions = document.querySelector('[aria-controls=layer-options]');
        layerOptions.click();
        await sleep(100);
        if (!document.querySelector('.layer-pop:popover-open')) throw Error('Menu de camadas');
        layerOptions.click();
        originalLayer.click();
        const fileMenu = async (category) => {
          Array.from(document.querySelectorAll('.menu-btn')).find(b=>b.textContent.trim()==='Arquivo').click();
          await sleep(120);
          Array.from(document.querySelectorAll('.dropdown-item')).find(b=>b.textContent.includes(category)).click();
          await sleep(100);
        };
        if(document.querySelector('.scene-actions [aria-label="Ações da cena"]')||!document.querySelector('.scene-header .quick-brush'))throw Error('Barra da cena');
        await workspaceMenu('Animação');
        const menuTexts = Array.from(document.querySelectorAll('.menu-btn')).map(b => (b.textContent || '').trim());
        await fileMenu('Importar');
        const toolbarTexts=Array.from(document.querySelectorAll('.dropdown-item')).map(b=>b.innerText.trim());
        for(const label of ['Abrir imagem','Inserir imagem como camada'])if(!toolbarTexts.some(t=>t.startsWith(label)))throw Error(label);

        window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true})); await sleep(90);
        // Test Filtros -> Lazy PostProcessModal (GPU WebGL2)
        const filtrosBtn = Array.from(document.querySelectorAll('.menu-btn')).find(b => b.textContent.trim() === 'Filtros');
        filtrosBtn && filtrosBtn.click();
        await sleep(120);
        Array.from(document.querySelectorAll('.dropdown-item')).find(b=>b.textContent.includes('Efeitos')).click(); await sleep(100);
        const ppItem = Array.from(document.querySelectorAll('.dropdown-item')).find(b => /Pós-Produção/i.test(b.textContent || ''));
        ppItem && ppItem.click();
        await sleep(300);
        const postRoot = document.querySelector('[data-group=post]');
        const postProcessOpened = !!postRoot?.querySelector('input[type=range]');
        postRoot.querySelector('.cs-post-factory button').click();
        await sleep(120);
        const comparePost = postRoot.querySelector('.compare-post');
        if(comparePost.disabled) throw Error('Comparação indisponível');
        for(const event of ['keydown','keyup']){
          comparePost.dispatchEvent(new KeyboardEvent(event,{key:'Enter',bubbles:true}));
          await sleep(90);
          if(comparePost.getAttribute('aria-pressed')!==String(event==='keydown')) throw Error('Comparar original');
        }
        const presetName = postRoot.querySelector('[aria-label="Nome do preset"]');
        const savePreset = presetName.parentElement.querySelector('button');
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(presetName,'Teste de acabamento');
        presetName.dispatchEvent(new Event('input',{bubbles:true}));
        await sleep(100);
        savePreset.click();
        await sleep(100);
        const closePost = () => document.querySelector('[data-group=post] .panel-hide').click();
        closePost();
        await sleep(100);
        if (document.querySelector('[data-group=post]')) throw Error('Ocultar Pós-produção');
        await workspaceMenu('Pós-produção','Painéis');
        menuLayout.click();
        await sleep(200);
        if (document.querySelector('[aria-label="Meus presets"]')?.value !== 'Teste de acabamento') throw Error('Preset de pós-produção não persistiu');
        closePost();
        await sleep(100);

        // Test Lazy BlurModal (Ctrl+Shift+B -> GPU Motion/Radial Blur)
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'b', ctrlKey: true, shiftKey: true, bubbles: true }));
        await sleep(300);
        const blurModalOpened = /Desfoque/i.test(document.body.innerText);
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        await sleep(100);

        // Test Lazy HsvModal (Ctrl+U -> GPU HSL)
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'u', ctrlKey: true, bubbles: true }));
        await sleep(300);
        const hsvModalOpened = /Matiz|Hue/i.test(document.body.innerText);
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        await sleep(100);

        // Test Lazy LevelsModal (Ctrl+L -> GPU LUT Levels)
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'l', ctrlKey: true, bubbles: true }));
        await sleep(300);
        const levelsModalOpened = /Níveis|Brilho/i.test(document.body.innerText);
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        await sleep(100);

        // Test Opções -> Lazy SettingsModal
        const opcoesBtn = Array.from(document.querySelectorAll('.menu-btn')).find(b => b.textContent.trim() === 'Opções');
        opcoesBtn && opcoesBtn.click();
        await sleep(120);
        Array.from(document.querySelectorAll('.dropdown-item')).find(b=>b.textContent.includes('Preferências')).click(); await sleep(100);
        const settingsItem = Array.from(document.querySelectorAll('.dropdown-item')).find(b => /Configurações e Atalhos/i.test(b.textContent || ''));
        settingsItem && settingsItem.click();
        await sleep(300);
        const settingsOpened = document.body.innerText.includes('Configurações do CelSketch');
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        await sleep(100);

        // Test REC & Guias popovers
        const recBtn = document.querySelector('.scene-actions [data-recording]');
        recBtn && recBtn.click();
        await sleep(120);
        const recEl = document.querySelector('[data-tb-popover]');
        const recPopoverOpen = Boolean(recEl) && /timelapse/i.test(recEl.innerText);
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        await sleep(100);

        Array.from(document.querySelectorAll('.menu-btn')).find(b=>b.textContent.trim()==='Exibir').click();
        await sleep(120);
        Array.from(document.querySelectorAll('.dropdown-item')).find(b=>b.textContent.includes('Guias e animação')).click();
        await sleep(120);
        const guiasPopoverOpen = Array.from(document.querySelectorAll('.dropdown-item')).some(b=>/grade 12-field/i.test(b.innerText)) && !toolbarTexts.some(t=>/Guias|Traço|Notas|Referências|Gravação/i.test(t));
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        await sleep(100);

        // Test Brush Size Visual HUD via ']'
        window.dispatchEvent(new KeyboardEvent('keydown', { key: ']', code: 'BracketRight', bubbles: true }));
        await sleep(150);
        const brushHudVisible = /\\d+\\s*px/.test(document.body.innerText) && (document.body.innerText.includes('Pincel') || document.body.innerText.includes('Lápis'));

        // Test Ctrl+S -> Binary ZIP .celsketch v2 codec
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 's', ctrlKey: true, bubbles: true }));
        await sleep(300);

        const perspective = document.querySelector('[data-tool-group="perspective"] button');
        const guideMenu = () => document.querySelector('[data-tools-flyout="perspective"]');
        if (!perspective || document.querySelector('.drawing-guides select')) throw Error('Perspective trigger');
        perspective.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
        await sleep(80);
        const hoveredMenu = guideMenu();
        perspective.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
        await sleep(80);
        if (!hoveredMenu || guideMenu() !== hoveredMenu) throw Error('Perspective hover and click');
        const originalMode = hoveredMenu.querySelector('[data-current]').textContent;
        const nextMode = hoveredMenu.querySelector('button:not([data-current])');
        nextMode.click();
        await sleep(80);
        if (guideMenu()) throw Error('Perspective selection did not close');
        perspective.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
        await sleep(80);
        if (guideMenu()?.querySelector('[data-current]')?.textContent !== nextMode.textContent) throw Error('Perspective selection');
        Array.from(guideMenu().querySelectorAll('button')).find(item => item.textContent === originalMode).click();
        await sleep(80);
        perspective.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
        await sleep(80);
        if (!guideMenu() || document.activeElement !== guideMenu().querySelector('[data-current]')) throw Error('Perspective focus');
        document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        await sleep(80);
        if (guideMenu() || document.activeElement !== perspective) throw Error('Perspective Escape');
        perspective.blur();

        // v1.6.0: Grouped Shapes & Fill tool flyouts + Polygon/Star/Arrow!
        const shapesGroupBtn = document.querySelector('[data-tool-group="shapes"] button');
        const fillGroupBtn = document.querySelector('[data-tool-group="fill"] button');
        const hasGroupedTools = Boolean(shapesGroupBtn && fillGroupBtn);
        let shapesFlyoutHasNewTools = false;
        if (shapesGroupBtn) {
          shapesGroupBtn.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
          await sleep(120);
          const flyout = document.querySelector('[data-tools-flyout="shapes"]');
          if (flyout) {
            const txt = flyout.innerText;
            shapesFlyoutHasNewTools =
              /Linha/i.test(txt) &&
              /Retângulo/i.test(txt) &&
              /Elipse/i.test(txt) &&
              /Polígono/i.test(txt) &&
              /Estrela/i.test(txt) &&
              /Seta/i.test(txt);
            const starBtn = Array.from(flyout.querySelectorAll('button')).find(b => /Estrela/i.test(b.textContent || ''));
            starBtn && starBtn.click();
            await sleep(80);
          }
        }

        // v1.6.0: Insert Layer ABOVE Selected Layer (not always top!)
        // Start by adding one layer at top, then select the bottom layer and press Ctrl+R -> new layer must appear right above bottom (index > 0)!
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'r', ctrlKey: true, bubbles: true }));
        await sleep(120);
        const rowsBeforeInsert = Array.from(document.querySelectorAll('[data-layer-row]'));
        const bottomRow = rowsBeforeInsert[rowsBeforeInsert.length - 1];
        const bottomLayerId = bottomRow ? bottomRow.getAttribute('data-layer-row') : null;
        if (bottomRow) {
          bottomRow.click();
          await sleep(80);
        }
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'r', ctrlKey: true, bubbles: true }));
        await sleep(140);
        const rowsAfterInsert = Array.from(document.querySelectorAll('[data-layer-row]'));
        const bottomIdxAfter = rowsAfterInsert.findIndex(r => r.getAttribute('data-layer-row') === bottomLayerId);
        const insertedAboveActive =
          rowsAfterInsert.length === rowsBeforeInsert.length + 1 &&
          bottomIdxAfter >= 2; // inserted right above bottom, NOT at index 0!

        // v1.6.0 + v1.8.1: Clipping Mask Ctrl+Alt+G + Unmistakable Visual Feedback (badge, toolbar button, status pill, no HUD toast)
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'g', ctrlKey: true, altKey: true, bubbles: true }));
        await sleep(160);
        const clipMaskToggled = Boolean(document.querySelector('[data-layer-row][data-clipping="true"]'));
        const clipMaskVisualFeedback = Boolean(
          document.querySelector('[data-clipping-badge="true"]') &&
          !document.querySelector('[data-status-clipping="true"]') &&
          !document.querySelector('[data-clipping-toast="true"]') &&
          /Clip ON/i.test(document.querySelector('[data-clipping-toolbar-btn="true"]')?.textContent || '')
        );
        // Toggle back off so merge test stays clean
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'g', ctrlKey: true, altKey: true, bubbles: true }));
        await sleep(100);

        // v1.6.0: Right-Click Layer Context Menu + Merge Selected Layers (Ctrl+E)
        const rowsForMerge = Array.from(document.querySelectorAll('[data-layer-row]'));
        let contextMenuHasMerge = false;
        let mergedSelectedOk = false;
        if (rowsForMerge.length >= 2) {
          rowsForMerge[0].click();
          await sleep(60);
          rowsForMerge[1].dispatchEvent(new MouseEvent('click', { bubbles: true, ctrlKey: true }));
          await sleep(80);
          rowsForMerge[0].dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 120, clientY: 500 }));
          await sleep(120);
          const ctxMenu = document.querySelector('[data-layer-context-menu]');
          contextMenuHasMerge = Boolean(ctxMenu && /Mesclar Camadas/i.test(ctxMenu.innerText) && /Ctrl\\+Alt\\+G/i.test(ctxMenu.innerText));
          window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
          await sleep(80);
          const countBeforeMerge = document.querySelectorAll('[data-layer-row]').length;
          window.dispatchEvent(new KeyboardEvent('keydown', { key: 'e', ctrlKey: true, bubbles: true }));
          await sleep(180);
          const countAfterMerge = document.querySelectorAll('[data-layer-row]').length;
          mergedSelectedOk = countAfterMerge === countBeforeMerge - 1;
        }

        // v1.6.0: Real Pixel Liquify (J) smoke test (draw stroke, then warp with Liquify!)
        const stageCanvas = document.querySelector('canvas');
        let liquifyWorked = false;
        if (stageCanvas) {
          const rect = stageCanvas.getBoundingClientRect();
          const cx = rect.left + rect.width * 0.5;
          const cy = rect.top + rect.height * 0.5;
          // Switch to brush (B) and draw a horizontal line
          window.dispatchEvent(new KeyboardEvent('keydown', { key: 'b', bubbles: true }));
          await sleep(60);
          stageCanvas.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: cx - 60, clientY: cy, buttons: 1, pointerId: 1, pointerType: 'mouse' }));
          stageCanvas.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX: cx, clientY: cy, buttons: 1, pointerId: 1, pointerType: 'mouse' }));
          stageCanvas.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX: cx + 60, clientY: cy, buttons: 1, pointerId: 1, pointerType: 'mouse' }));
          stageCanvas.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, clientX: cx + 60, clientY: cy, buttons: 0, pointerId: 1, pointerType: 'mouse' }));
          await sleep(120);
          const beforeUrl = stageCanvas.toDataURL();
          // Switch to Liquify (J) and push the stroke vertically!
          window.dispatchEvent(new KeyboardEvent('keydown', { key: 'j', bubbles: true }));
          await sleep(60);
          stageCanvas.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: cx, clientY: cy, buttons: 1, pointerId: 2, pointerType: 'mouse' }));
          stageCanvas.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX: cx, clientY: cy - 30, buttons: 1, pointerId: 2, pointerType: 'mouse' }));
          stageCanvas.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX: cx, clientY: cy - 60, buttons: 1, pointerId: 2, pointerType: 'mouse' }));
          stageCanvas.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, clientX: cx, clientY: cy - 60, buttons: 0, pointerId: 2, pointerType: 'mouse' }));
          await sleep(160);
          const afterUrl = stageCanvas.toDataURL();
          liquifyWorked = beforeUrl !== afterUrl;
        }

        // v1.7.2: Comprehensive real-world Smart Fill tests:
        //  (1) Empty Color Layer above Line Art Layer + Enclose & Fill Lasso
        //  (2) Open Sketchy Lineart with ~18px gap (Auto-Gap Rescue!)
        //  (3) 1-Click Full-Frame Silhouette Fill button
        //  (4) Smart Fill Brush (Pincel Mágico) sweeping across enclosed area!
        let fillFlyoutHasEnclose = false;
        let encloseFillOnEmptyLayerWorked = false;
        let encloseFillOpenGapWorked = false;
        let oneClickSilhouetteWorked = false;
        let smartFillBrushWorked = false;
        let deleteAndRefillWorked = false;
        let specificLayerRefWorked = false;
        if (fillGroupBtn) {
          fillGroupBtn.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
          await sleep(120);
          const fillFlyout = document.querySelector('[data-tools-flyout="fill"]');
          if (fillFlyout) {
            fillFlyoutHasEnclose = /Preenchimento Inteligente/i.test(fillFlyout.innerText);
            const encBtn = Array.from(fillFlyout.querySelectorAll('button')).find(b => /Preenchimento Inteligente/i.test(b.textContent || ''));
            encBtn && encBtn.click();
            await sleep(80);
          }
        }
        if (stageCanvas) {
          const rect = stageCanvas.getBoundingClientRect();
          const cx = rect.left + rect.width * 0.5;
          const cy = rect.top + rect.height * 0.5;
          const dragPath = async (pts, pid) => {
            stageCanvas.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: pts[0][0], clientY: pts[0][1], buttons: 1, pointerId: pid, pointerType: 'mouse' }));
            await sleep(45);
            for (let i = 1; i < pts.length; i++) {
              stageCanvas.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX: pts[i][0], clientY: pts[i][1], buttons: 1, pointerId: pid, pointerType: 'mouse' }));
            }
            await sleep(30);
            const last = pts[pts.length - 1];
            stageCanvas.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, clientX: last[0], clientY: last[1], buttons: 0, pointerId: pid, pointerType: 'mouse' }));
            await sleep(80);
          };
          const sampleStagePixel = (clientX, clientY) => {
            const r = stageCanvas.getBoundingClientRect();
            const dpr = stageCanvas.width / Math.max(1, r.width);
            const px = Math.max(0, Math.min(stageCanvas.width - 1, Math.round((clientX - r.left) * dpr)));
            const py = Math.max(0, Math.min(stageCanvas.height - 1, Math.round((clientY - r.top) * dpr)));
            const ctx = stageCanvas.getContext('2d');
            return Array.from(ctx.getImageData(px, py, 1, 1).data);
          };

          // Draw closed Rectangle Line Art on Layer A, then create EMPTY Color Layer B above it!
          window.dispatchEvent(new KeyboardEvent('keydown', { key: 'r', ctrlKey: true, bubbles: true }));
          await sleep(90);
          const sBtn = document.querySelector('[data-tool-group="shapes"] button');
          if (sBtn) {
            sBtn.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
            await sleep(80);
            const sf = document.querySelector('[data-tools-flyout="shapes"]');
            const rectTool = sf && Array.from(sf.querySelectorAll('button')).find(b => /Retângulo/i.test(b.textContent || ''));
            rectTool && rectTool.click();
            await sleep(60);
          }
          await dragPath([[cx - 42, cy - 42], [cx + 42, cy + 42]], 3);
          window.dispatchEvent(new KeyboardEvent('keydown', { key: 'r', ctrlKey: true, bubbles: true }));
          await sleep(90);

          // Open Tool Properties tab so we can switch between the 3 clean modes!
          const propTab = Array.from(document.querySelectorAll('.panel-tab')).find(b => /Ferramenta/i.test(b.textContent || ''));
          propTab && propTab.click();
          await sleep(100);
          window.dispatchEvent(new KeyboardEvent('keydown', { key: 'F', shiftKey: true, bubbles: true }));
          await sleep(80);

          // Test 1: OUTSIDE-CLICK SILHOUETTE (Clicar Fora — default!) on EMPTY Layer B!
          const silBtn = document.querySelector('[data-enclose-mode="silhouette"]');
          silBtn && silBtn.click();
          await sleep(80);
          const centerBeforeOneClick = sampleStagePixel(cx, cy);
          // Click OUTSIDE the drawing in empty white background at (cx - 120, cy - 120)!
          stageCanvas.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: cx - 120, clientY: cy - 120, buttons: 1, pointerId: 4, pointerType: 'mouse' }));
          stageCanvas.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, clientX: cx - 120, clientY: cy - 120, buttons: 0, pointerId: 4, pointerType: 'mouse' }));
          await sleep(320);
          const oneClickToast = document.querySelector('[data-fill-toast]')?.textContent || 'none';
          const oneClickBbox = document.querySelector('[data-fill-toast]')?.getAttribute('data-fill-bbox') || '';
          const centerAfterOneClick = sampleStagePixel(cx, cy);
          const outsideAfterOneClick = sampleStagePixel(cx - 120, cy - 120);
          oneClickSilhouetteWorked =
            centerBeforeOneClick[0] > 200 && centerAfterOneClick[0] < 80 && outsideAfterOneClick[0] > 200;
          encloseFillOnEmptyLayerWorked = oneClickSilhouetteWorked;

          // Test 1B (v1.7.4 regression): DELETE the filled Color Layer B, pick specific Line Art layer in "Usar linhas de:", create a fresh Layer C, and re-fill!
          const delLayerBtn = document.querySelector('button[title*="Apagar Layer"]');
          delLayerBtn && delLayerBtn.click();
          await sleep(160);
          const centerAfterDelete = sampleStagePixel(cx, cy);
          // Re-fill directly after deleting the layer (and also test specific-layer dropdown!)
          const lineSourceSelect = document.querySelector('[data-fill-line-source="true"]');
          if (lineSourceSelect) {
            const layerOpts = Array.from(lineSourceSelect.options).filter(o => o.value !== 'all' && o.value !== 'active');
            specificLayerRefWorked = layerOpts.length >= 2;
          }
          // Create new Layer C and re-fill via Outside-Click!
          window.dispatchEvent(new KeyboardEvent('keydown', { key: 'r', ctrlKey: true, bubbles: true }));
          await sleep(100);
          stageCanvas.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: cx - 120, clientY: cy - 120, buttons: 1, pointerId: 14, pointerType: 'mouse' }));
          stageCanvas.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, clientX: cx - 120, clientY: cy - 120, buttons: 0, pointerId: 14, pointerType: 'mouse' }));
          await sleep(320);
          const centerAfterRefill = sampleStagePixel(cx, cy);
          const outsideAfterRefill = sampleStagePixel(cx - 120, cy - 120);
          deleteAndRefillWorked =
            centerAfterDelete[0] > 200 && centerAfterRefill[0] < 80 && outsideAfterRefill[0] > 200;

          // Undo, Test 2: Switch to Circular (Lasso) and fill an open hand-drawn shape with ~18px gap!
          window.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true }));
          await sleep(90);
          window.dispatchEvent(new KeyboardEvent('keydown', { key: 'l', bubbles: true }));
          await sleep(60);
          const ox = cx + 135;
          const oy = cy;
          await dragPath([[ox - 32, oy - 32], [ox + 32, oy - 32]], 5);
          await dragPath([[ox - 32, oy - 32], [ox - 32, oy + 32]], 6);
          await dragPath([[ox - 32, oy + 32], [ox + 32, oy + 32]], 7);
          await dragPath([[ox + 32, oy - 32], [ox + 32, oy - 9]], 8);
          await dragPath([[ox + 32, oy + 9], [ox + 32, oy + 32]], 9);
          await sleep(100);
          const gapCenterBefore = sampleStagePixel(ox, oy);
          window.dispatchEvent(new KeyboardEvent('keydown', { key: 'F', shiftKey: true, bubbles: true }));
          await sleep(60);
          const lassoModeBtn = document.querySelector('[data-enclose-mode="lasso"]');
          lassoModeBtn && lassoModeBtn.click();
          await sleep(80);
          await dragPath([
            [ox - 55, oy - 55],
            [ox + 55, oy - 55],
            [ox + 55, oy + 55],
            [ox - 55, oy + 55]
          ], 10);
          await sleep(260);
          const gapCenterAfter = sampleStagePixel(ox, oy);
          const gapOutsideAfter = sampleStagePixel(ox + 70, oy);
          encloseFillOpenGapWorked =
            gapCenterBefore[0] > 200 && gapCenterAfter[0] < 80 && gapOutsideAfter[0] > 200;

          // Undo, Test 3: Switch to Pincel (Smart Fill Brush) and sweep across the rectangle from outside to outside!
          window.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true }));
          await sleep(120);
          const brushModeBtn = document.querySelector('[data-enclose-mode="brush"]');
          const brushModeBtnFound = Boolean(brushModeBtn);
          brushModeBtn && brushModeBtn.click();
          await sleep(90);
          const centerBeforeBrush = sampleStagePixel(cx, cy);
          await dragPath([[cx - 90, cy], [cx, cy], [cx + 90, cy]], 11);
          await sleep(320);
          const smartBrushToast = document.querySelector('[data-fill-toast]')?.textContent || 'none';
          const centerAfterBrush = sampleStagePixel(cx, cy);
          const outsideAfterBrush = sampleStagePixel(cx - 120, cy - 120);
          smartFillBrushWorked =
            centerBeforeBrush[0] > 200 && centerAfterBrush[0] < 80 && outsideAfterBrush[0] > 200;
          window.__smartFillDebug = {
            oneClickToast,
            oneClickBbox,
            brushModeBtnFound,
            smartBrushToast,
            gapCenterAfter: gapCenterAfter[0],
            centerAfterOneClick: centerAfterOneClick[0],
            centerAfterBrush: centerAfterBrush[0]
          };
        }

        // Test Horizontal Timeline Virtualization with 600 frames!
        const timeline = document.querySelector('.timeline-pane');
        const counter = timeline.querySelector('.timeline-counter');
        const frameLabel = counter.textContent;
        if (!frameLabel.startsWith('Quadro ')) throw new Error('Expected frame number by default');
        counter.click();
        await sleep(40);
        if (!counter.textContent.includes(':')) throw new Error('Expected timecode');
        counter.click();
        await sleep(40);
        if (counter.textContent !== frameLabel) throw new Error('Counter changed the current frame');
        const onionButton = timeline.querySelector('button[title^="Onion Skin:"]');
        if (!timeline.querySelector('.timeline-onion-range')) onionButton.click();
        await sleep(40);
        const numberRect = timeline.querySelector('[data-current=true] .timeline-ruler-number').getBoundingClientRect();
        const onionRange = timeline.querySelector('.timeline-onion-range');
        if (!onionRange || numberRect.bottom > onionRange.getBoundingClientRect().top) {
          throw new Error('Onion skin overlaps frame numbers');
        }
        const triggers = Array.from(timeline.querySelectorAll('button[popovertarget]'));
        if (triggers.length !== 3) throw new Error('Missing timeline controls');
        for (const trigger of triggers) {
          const panel = document.getElementById(trigger.getAttribute('popovertarget'));
          if (panel.getClientRects().length) throw new Error('Timeline menu initially visible');
          trigger.click();
          await sleep(80);
          const rect = panel.getBoundingClientRect();
          const anchor = trigger.getBoundingClientRect();
          const verticalGap = Math.min(Math.abs(rect.bottom - anchor.top), Math.abs(rect.top - anchor.bottom));
          if (verticalGap > 5 || rect.right < anchor.left || rect.left > anchor.right) {
            throw new Error('Timeline menu detached from ' + trigger.textContent);
          }
          if (!panel.matches(':popover-open') || rect.width < 1 || rect.left < 0 ||
              rect.right > innerWidth || rect.top < 0 || rect.bottom > innerHeight) {
            throw new Error('Timeline menu outside viewport: ' + trigger.textContent);
          }
          trigger.click();
        }
        const fpsTrigger = triggers.find(button => button.textContent.includes('fps'));
        fpsTrigger.click();
        const totalInput = timeline.querySelector('[title="Total de Frames da Cena"] input');
        if (totalInput) {
          const nativeSetter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
          totalInput.focus();
          nativeSetter.call(totalInput, '600');
          totalInput.dispatchEvent(new Event('input', { bubbles: true }));
          totalInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
          totalInput.blur();
          await sleep(250);
        }
        fpsTrigger.click();
        const renderedRulerFrames = document.querySelectorAll('[title^="Frame "]').length;

        // v1.8.0 + v1.8.2 Test 1: Docked Checklist & Anotações panel + Custom Categories + Multiple Checklists (Scene + Global scopes)
        let notesChecklistWorked = false;
        let notesDockedMultiChecklistWorked = false;
        const notesBtn = document.querySelector('[data-notes-btn="true"]');
        if (notesBtn) {
          document.querySelector('[data-notes-btn]').click();
          await sleep(160);
          const notesPanel = document.querySelector('[data-notes-panel="true"]');
          const isDockedInWorkspace = Boolean(notesPanel && notesPanel.closest('.workspace-main'));
          if(!notesPanel?.querySelector('[data-notes-textarea]'))throw Error('Notas sem editor de texto');
          notesPanel.querySelector('[data-notes-tasks]').click();
          await sleep(80);
          notesPanel.querySelector('[data-notes-filters]').click();
          await sleep(80);
          const taskInput = document.querySelector('[data-new-task-input="true"]');
          const addTaskBtn = document.querySelector('[data-add-task-btn="true"]');
          if (notesPanel && taskInput && addTaskBtn) {
            const nativeSetter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
            // Create custom category ("Personagem")
            const newCatBtn = document.querySelector('[data-new-category-btn="true"]');
            newCatBtn && newCatBtn.click();
            await sleep(60);
            const newCatInput = document.querySelector('[data-new-category-input="true"]');
            const saveCatBtn = document.querySelector('[data-save-category-btn="true"]');
            if (newCatInput && saveCatBtn) {
              nativeSetter.call(newCatInput, 'Personagem');
              newCatInput.dispatchEvent(new Event('input', { bubbles: true }));
              await sleep(30);
              saveCatBtn.click();
              await sleep(80);
            }
            const customCatCreated = /Personagem/.test(notesPanel.innerText);
            // Reset filter back to "Todas" so all checklists remain visible
            const allCatChip = document.querySelector('[data-category-chip="all"]');
            allCatChip && allCatChip.click();
            await sleep(50);

            // Create a second checklist ("Revisão Final")
            const newListBtn = document.querySelector('[data-new-checklist-btn="true"]');
            newListBtn && newListBtn.click();
            await sleep(60);
            const newListInput = document.querySelector('[data-new-checklist-input="true"]');
            const saveListBtn = document.querySelector('[data-save-checklist-btn="true"]');
            if (newListInput && saveListBtn) {
              nativeSetter.call(newListInput, 'Revisão Final');
              newListInput.dispatchEvent(new Event('input', { bubbles: true }));
              await sleep(30);
              saveListBtn.click();
              await sleep(80);
            }
            const multiChecklistCount = document.querySelectorAll('[data-checklist-group]').length;
            notesDockedMultiChecklistWorked = Boolean(
              isDockedInWorkspace && customCatCreated && multiChecklistCount >= 2
            );

            // Add and complete a task in Scene checklist
            const firstTaskInput = document.querySelector('[data-new-task-input="true"]');
            const firstAddBtn = document.querySelector('[data-add-task-btn="true"]');
            if (firstTaskInput && firstAddBtn) {
              nativeSetter.call(firstTaskInput, 'Limpar lineart do personagem');
              firstTaskInput.dispatchEvent(new Event('input', { bubbles: true }));
              await sleep(40);
              firstAddBtn.click();
              await sleep(100);
            }
            const todoItem = document.querySelector('[data-checklist-item="todo"]');
            const checkBtn = todoItem && todoItem.querySelector('button');
            checkBtn && checkBtn.click();
            await sleep(80);
            const doneItem = document.querySelector('[data-checklist-item="done"]');

            // Switch to Global tab and add a global task accessible from any scene!
            const globalTab = document.querySelector('[data-notes-tab="global"]');
            globalTab && globalTab.click();
            await sleep(80);
            const globalInput = document.querySelector('[data-new-task-input="true"]');
            const globalAddBtn = document.querySelector('[data-add-task-btn="true"]');
            if (globalInput && globalAddBtn) {
              nativeSetter.call(globalInput, 'Revisar paleta geral do episodio');
              globalInput.dispatchEvent(new Event('input', { bubbles: true }));
              await sleep(40);
              globalAddBtn.click();
              await sleep(80);
            }
            const globalTaskVisible = Boolean(document.querySelector('[data-checklist-item="todo"]'));
            // Switch back to Scene tab and verify our completed scene task is still there
            const sceneTab = document.querySelector('[data-notes-tab="scene"]');
            sceneTab && sceneTab.click();
            await sleep(80);
            const sceneTaskPersisted = Boolean(document.querySelector('[data-checklist-item="done"]'));
            notesChecklistWorked = Boolean(todoItem && doneItem && globalTaskVisible && sceneTaskPersisted);
          }
          // Close notes panel cleanly
          document.querySelector('[data-notes-btn]').click();
          await sleep(80);
        }

        // v1.8.0 Test 2: Per-Scene Reference Board isolation across scene tabs!
        let perSceneRefBoardIsolated = false;
        const refBtn = document.querySelector('[data-ref-btn="true"]');
        if (refBtn) {
          document.querySelector('[data-ref-btn]').click();
          await sleep(220);
          const addRefNoteBtn = document.querySelector('[data-ref-window] button[title="Adicionar Nota de Texto"]');
          if (addRefNoteBtn) {
            addRefNoteBtn.click();
            await sleep(220);
            const scene1RefCount = document.querySelectorAll('[data-ref-window] [data-ref-item]').length;
            // Create a new blank scene tab (+) -> opens NewProjectModal inside Editor, then create -> its Reference Board MUST start completely empty (0 items)!
            const newSceneBtn = document.querySelector('button[title*="Nova cena em nova aba"]');
            if (newSceneBtn) {
              newSceneBtn.click();
              await sleep(220);
              const createBtn2 = document.querySelector('[data-new-project-create="true"]');
              if (createBtn2) {
                createBtn2.click();
                await sleep(240);
              }
              const scene2RefCount = document.querySelectorAll('[data-ref-window] [data-ref-item]').length;
              // Switch back to Scene 1 tab -> its Reference Board MUST restore its 1 item!
              const sceneTabs = Array.from(document.querySelectorAll('.center-pane .scene-strip > .panel-tab'));
              if (sceneTabs.length >= 2) {
                sceneTabs[0].click();
                await sleep(240);
                const scene1RestoredCount = document.querySelectorAll('[data-ref-window] [data-ref-item]').length;
                perSceneRefBoardIsolated = scene1RefCount === 1 && scene2RefCount === 0 && scene1RestoredCount === 1;
              }
            }
          }
          document.querySelector('[data-ref-btn]').click();
          await sleep(80);
        }

        // v1.8.1 Test: GIF Export 0-100% Optimization Slider + Full-Res 256-color GIF89a export!
        let gifOptSliderWorked = false;
        for(let i=0;i<2;i++){
          await fileMenu('Salvar e exportar');
          Array.from(document.querySelectorAll('.dropdown-item')).find(b=>b.textContent.includes('Salvar cópia PNG')).click();
          await sleep(400);
        }
        await fileMenu('Salvar e exportar');
        const exportBtn = Array.from(document.querySelectorAll('.dropdown-item')).find(b => b.textContent.trim()==='Exportar…');
        if (exportBtn) {
          exportBtn.click();
          await sleep(180);
          const gifFmtBtn = Array.from(document.querySelectorAll('button')).find(b => /GIF Animado/i.test(b.textContent || ''));
          gifFmtBtn && gifFmtBtn.click();
          await sleep(100);
          const slider = document.querySelector('[data-gif-opt-slider="true"]');
          const specsAt0 = document.querySelector('[data-gif-opt-specs="true"]')?.textContent || '';
          const nativeSetter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
          let specsAt85 = '';
          if (slider) {
            nativeSetter.call(slider, '85');
            slider.dispatchEvent(new Event('input', { bubbles: true }));
            slider.dispatchEvent(new Event('change', { bubbles: true }));
            await sleep(80);
            specsAt85 = document.querySelector('[data-gif-opt-specs="true"]')?.textContent || '';
            // Set back to 0% (Original) and export 2 frames so we verify GIF89a output quickly
            nativeSetter.call(slider, '0');
            slider.dispatchEvent(new Event('input', { bubbles: true }));
            slider.dispatchEvent(new Event('change', { bubbles: true }));
            await sleep(60);
          }
          // Limit end frame to 2 for a super fast E2E encode test
          const numInputsExp = Array.from(document.querySelectorAll('input[type="number"]'));
          const endInputExp = numInputsExp[numInputsExp.length - 1];
          if (endInputExp) {
            nativeSetter.call(endInputExp, '2');
            endInputExp.dispatchEvent(new Event('input', { bubbles: true }));
            endInputExp.dispatchEvent(new Event('change', { bubbles: true }));
            await sleep(40);
          }
          const runExpBtn = Array.from(document.querySelectorAll('button')).reverse().find(b => b.textContent?.trim() === 'Exportar');
          runExpBtn && runExpBtn.click();
          await sleep(900);
          gifOptSliderWorked = Boolean(
            slider &&
            /1920×1080/.test(specsAt0) &&
            /256 cores/.test(specsAt0) &&
            !/1920×1080/.test(specsAt85)
          );
          const closeExpBtn = Array.from(document.querySelectorAll('button')).find(b => b.textContent?.trim() === 'Fechar');
          closeExpBtn && closeExpBtn.click();
          await sleep(100);
        }

        await workspaceMenu('Ilustração');
        const illustrationOpened = Boolean(document.querySelector('.illustration-shelf')) && !document.querySelector('.timeline-pane');
        const holdWheel=()=>document.querySelector('[data-drawing-canvas]').dispatchEvent(new PointerEvent('pointerdown',{button:2,buttons:2,pointerId:22,bubbles:true,cancelable:true,clientX:420,clientY:320}));
        const releaseWheel=(x,y)=>window.dispatchEvent(new PointerEvent('pointerup',{button:2,pointerId:22,bubbles:true,clientX:x,clientY:y}));
        holdWheel();
        await sleep(200);
        if(!document.querySelector('.wheel-popup[open]')) throw Error('Roda pelo botão direito');
        releaseWheel(420,320);
        await sleep(100);
        if(document.querySelector('.wheel-popup')) throw Error('Fechar roda pelo botão direito');
        holdWheel();
        await sleep(250);
        const sector=document.querySelector('[data-wheel-action=eraser] path').getBoundingClientRect();
        releaseWheel(sector.left+sector.width/2,sector.top+sector.height/2);
        await sleep(100);
        if(!document.querySelector('.quick-brush [aria-label*=borracha]'))throw Error('Escolher borracha ao soltar');
        window.dispatchEvent(new KeyboardEvent('keydown',{key:'b',bubbles:true}));
        await sleep(100);
        const openWheel = async () => {
          window.dispatchEvent(new KeyboardEvent('keydown',{key:'F2',bubbles:true}));
          for (let i=0;i<40 && !document.querySelector('.wheel-hub');i++) await sleep(30);
          const edit = document.querySelector('.wheel-hub > button');
          if (!edit) throw Error('Menu radial ausente');
          edit.click();
          await sleep(50);
        };
        await openWheel();
        const model = () => document.querySelector('[aria-label="Modelo ativo"]');
        const defaultsWorked = model().value === 'drawing' && model().options.length === 2;
        document.querySelector('[title="Criar modelo"]').click();
        await sleep(40);
        const nameInput = document.querySelector('[aria-label="Nome do novo modelo"]');
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(nameInput,'Estudo de cor');
        nameInput.dispatchEvent(new Event('input',{bubbles:true}));
        await sleep(40);
        nameInput.form.requestSubmit();
        await sleep(50);
        const customId = model().value;
        const add = document.querySelector('[aria-label="Adicionar ferramenta"]');
        for (const id of ['pencil','eraser','brush','paint','prev','next','undo','redo','values']) {
          add.value=id;add.dispatchEvent(new Event('change',{bubbles:true}));await sleep(20);
        }
        Array.from(document.querySelectorAll('.wheel-editor button')).find(b=>b.textContent==='Usar roda').click();
        await sleep(40);
        document.querySelector('[title="Próxima página"]').click();
        await sleep(40);
        document.querySelector('[role="button"][aria-label="Conferir valores"]').dispatchEvent(new MouseEvent('click',{bubbles:true}));
        await sleep(60);
        const gray = document.querySelector('.center-pane canvas[style*="touch-action"]').style.filter;
        await openWheel();
        const radialWorked = defaultsWorked && model().value===customId && gray.includes('grayscale');
        document.querySelector('.wheel-editor [title="Fechar"]').click();
        await sleep(50);
        window.dispatchEvent(new KeyboardEvent('keydown',{key:'y',ctrlKey:true,bubbles:true}));
        await workspaceMenu('Adicionar referência', 'Referências e notas');
        for (let step = 0; step < 30 && !document.querySelector('[data-lock-reference]'); step++) await sleep(50);
        const modelSelect = document.querySelector('[aria-label=Modelo]');
        modelSelect.value = 'figure';
        modelSelect.dispatchEvent(new Event('change', { bubbles: true }));
        await sleep(100);
        const poseHandles = document.querySelectorAll('[data-pose-handle]').length;
        document.querySelector('[data-lock-reference]').click();
        await sleep(100);
        await workspaceMenu('Animação');
        const illustrationWorked = illustrationOpened && poseHandles === 6 && Boolean(document.querySelector('.timeline-pane'));
        // Trigger Ctrl+S one more time so the saved ZIP includes our scene notes & per-scene referenceBoard!
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 's', ctrlKey: true, bubbles: true }));
        await sleep(260);

        return {
          menuTexts,
          toolbarTexts,
          postProcessOpened,
          blurModalOpened,
          hsvModalOpened,
          levelsModalOpened,
          settingsOpened,
          recPopoverOpen,
          guiasPopoverOpen,
          brushHudVisible,
          hasGroupedTools,
          shapesFlyoutHasNewTools,
          lastLayerDeleteUndo,
          insertedAboveActive,
          clipMaskToggled,
          clipMaskVisualFeedback,
          contextMenuHasMerge,
          mergedSelectedOk,
          liquifyWorked,
          fillFlyoutHasEnclose,
          encloseFillOnEmptyLayerWorked,
          encloseFillOpenGapWorked,
          oneClickSilhouetteWorked,
          smartFillBrushWorked,
          deleteAndRefillWorked,
          specificLayerRefWorked,
          notesChecklistWorked,
          notesDockedMultiChecklistWorked,
          welcomeCleanSidebar,
          newProjectModalOpened,
          perSceneRefBoardIsolated,
          radialWorked,
          illustrationWorked,
          gifOptSliderWorked,
          smartFillDebug: window.__smartFillDebug || null,
          renderedRulerFramesFor600: renderedRulerFrames,
          timelineVirtualized: renderedRulerFrames > 10 && renderedRulerFrames < 140
        };
      })()
    `);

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

    const savedBytes = lastSavedPayload instanceof Uint8Array ? lastSavedPayload : null;
    report.zipCodec = {
      savedAsBinary: Boolean(savedBytes),
      isValidZipHeader: Boolean(
        savedBytes &&
          savedBytes.length > 40 &&
          savedBytes[0] === 0x50 &&
          savedBytes[1] === 0x4b &&
          savedBytes[2] === 0x03 &&
          savedBytes[3] === 0x04
      ),
      byteLength: savedBytes ? savedBytes.length : 0
    };

    report.gifExport = {
      exported: Boolean(lastExportedGifBytes && lastExportedGifBytes.length > 64),
      isValidGif89a: Boolean(
        lastExportedGifBytes &&
          lastExportedGifBytes.length > 64 &&
          String.fromCharCode(...lastExportedGifBytes.slice(0, 6)) === 'GIF89a'
      ),
      byteLength: lastExportedGifBytes ? lastExportedGifBytes.length : 0
    };

    report.copies=copies;
    report.ok =
      copies.join(',')==='png,jpeg' &&
      report.errors.length === 0 &&
      report.launcher.hasTitle &&
      report.launcher.hasOpenBtn &&
      report.launcher.hasHeroCard &&
      report.launcher.hasTabs &&
      report.editor.postProcessOpened &&
      report.editor.blurModalOpened &&
      report.editor.hsvModalOpened &&
      report.editor.levelsModalOpened &&
      report.editor.settingsOpened &&
      report.editor.recPopoverOpen &&
      report.editor.guiasPopoverOpen &&
      report.editor.brushHudVisible &&
      report.editor.hasGroupedTools &&
      report.editor.shapesFlyoutHasNewTools &&
      report.editor.lastLayerDeleteUndo &&
      report.editor.insertedAboveActive &&
      report.editor.clipMaskToggled &&
      report.editor.clipMaskVisualFeedback &&
      report.editor.contextMenuHasMerge &&
      report.editor.mergedSelectedOk &&
      report.editor.liquifyWorked &&
      report.editor.fillFlyoutHasEnclose &&
      report.editor.encloseFillOnEmptyLayerWorked &&
      report.editor.encloseFillOpenGapWorked &&
      report.editor.oneClickSilhouetteWorked &&
      report.editor.smartFillBrushWorked &&
      report.editor.deleteAndRefillWorked &&
      report.editor.specificLayerRefWorked &&
      report.editor.notesChecklistWorked &&
      report.editor.notesDockedMultiChecklistWorked &&
      report.editor.welcomeCleanSidebar &&
      report.editor.newProjectModalOpened &&
      report.editor.perSceneRefBoardIsolated &&
      report.editor.radialWorked &&
      report.editor.illustrationWorked &&
      report.editor.gifOptSliderWorked &&
      report.gifExport.isValidGif89a &&
      report.editor.timelineVirtualized &&
      report.zipCodec.isValidZipHeader &&
      report.webglBenchmark.hasWebGL2 &&
      report.reference.rendered &&
      report.reference.hasRotateHandle &&
      report.reference.flippedWithF1 &&
      report.reference.rotated15 &&
      report.reference.resetRot0 &&
      report.reference.decodedGifFrames === 2 &&
      report.reference.groupCreated &&
      report.reference.groupDuplicated;
  } catch (err) {
    report.errors.push(String(err && err.stack ? err.stack : err));
  }

  fs.writeFileSync(reportPath, JSON.stringify(report, null, 2), 'utf-8');
  app.exit(report.ok ? 0 : 1);
});
