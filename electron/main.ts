import type { LibraryAction } from './libraryAction';
import { app, BrowserWindow, ipcMain, dialog, Menu, screen, shell } from 'electron';
import * as path from 'path';
import * as fs from 'fs';
import { execFile } from 'child_process';
import {
  checkForUpdates,
  downloadUpdate,
  cancelActiveDownload,
  installDownloadedUpdate,
  detectInstallMode,
  type UpdateCheckResult,
  type InstallMode
} from './updater';

const fsp = fs.promises;

// Stable GPU acceleration (avoid enable-zero-copy which causes 2D canvas context loss/blanking on Windows Electron 33)
app.commandLine.appendSwitch('enable-gpu-rasterization');
app.commandLine.appendSwitch('enable-accelerated-2d-canvas');
app.commandLine.appendSwitch('disable-renderer-backgrounding');

let launcherWindow: BrowserWindow | null = null;
let mainWindow: BrowserWindow | null = null;
let refWindow: BrowserWindow | null = null;
let sharedRefBoardJson: string | null = null;
let hasUnsavedChanges = false;
let forceClosing = false;

let pendingLibraryAction: LibraryAction | null = null;
let editorReady = false;
let pendingLaunchFile: string | null = null;
let lastUpdateCheck: UpdateCheckResult | null = null;

interface LauncherPrefs {
  alwaysAnimate: boolean;
  autoLaunchIfUpToDate: boolean;
}

function getLauncherPrefsPath(): string {
  return path.join(app.getPath('userData'), 'launcher_prefs.json');
}

// Chromium reads the motion override before renderer processes start.
try {
  const prefs = JSON.parse(fs.readFileSync(getLauncherPrefsPath(), 'utf8'));
  if (prefs.alwaysAnimate === true) app.commandLine.appendSwitch('force-prefers-no-reduced-motion');
} catch { /* A new profile follows the operating system. */ }

async function readLauncherPrefs(): Promise<LauncherPrefs> {
  try {
    const raw = await fsp.readFile(getLauncherPrefsPath(), 'utf-8');
    const parsed = JSON.parse(raw);
    return {
      alwaysAnimate: parsed?.alwaysAnimate === true,
      autoLaunchIfUpToDate: Boolean(parsed?.autoLaunchIfUpToDate)
    };
  } catch {
    return { alwaysAnimate: false, autoLaunchIfUpToDate: false };
  }
}

async function writeLauncherPrefs(prefs: Partial<LauncherPrefs>): Promise<LauncherPrefs> {
  const current = await readLauncherPrefs();
  const next: LauncherPrefs = {
    alwaysAnimate: prefs.alwaysAnimate ?? current.alwaysAnimate,
    autoLaunchIfUpToDate:
      typeof prefs.autoLaunchIfUpToDate === 'boolean' ? prefs.autoLaunchIfUpToDate : current.autoLaunchIfUpToDate
  };
  try {
    await writeFileAtomic(getLauncherPrefsPath(), JSON.stringify(next, null, 2));
  } catch {
    // ignore
  }
  return next;
}

const PROJECT_EXTS = new Set(['.celsketch', '.nexo', '.hrm']);

function extractProjectPathFromArgv(argv: string[]): string | null {
  for (const arg of argv.slice(1)) {
    if (!arg || arg.startsWith('-')) continue;
    const ext = path.extname(arg).toLowerCase();
    if (PROJECT_EXTS.has(ext) && fs.existsSync(arg)) {
      return path.resolve(arg);
    }
  }
  return null;
}

function sanitizeFilename(name: string, fallback = 'Untitled'): string {
  const cleaned = (name || '').replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').trim();
  return cleaned || fallback;
}

const writeQueues = new Map<string, Promise<void>>();

async function writeFileAtomic(targetPath: string, data: string | Buffer): Promise<void> {
  const normKey = path.resolve(targetPath).toLowerCase();
  const prev = writeQueues.get(normKey) || Promise.resolve();
  const run = prev
    .catch(() => {})
    .then(async () => {
      const dir = path.dirname(targetPath);
      await fsp.mkdir(dir, { recursive: true });
      const rand = Math.random().toString(36).slice(2, 8);
      const tmpPath = `${targetPath}.tmp-${process.pid}-${Date.now()}-${rand}`;
      try {
        await fsp.writeFile(tmpPath, data);
        let renamed = false;
        for (let attempt = 0; attempt < 5; attempt++) {
          try {
            await fsp.rename(tmpPath, targetPath);
            renamed = true;
            break;
          } catch (err: any) {
            if (err?.code === 'EPERM' || err?.code === 'EBUSY' || err?.code === 'EACCES') {
              await new Promise((r) => setTimeout(r, 80 * (attempt + 1)));
              continue;
            }
            throw err;
          }
        }
        if (!renamed) {
          await fsp.copyFile(tmpPath, targetPath);
          try {
            await fsp.unlink(tmpPath);
          } catch {
            // ignore
          }
        }
      } catch (err) {
        try {
          await fsp.unlink(tmpPath);
        } catch {
          // ignore cleanup error
        }
        throw err;
      }
    });
  writeQueues.set(normKey, run);
  try {
    await run;
  } finally {
    if (writeQueues.get(normKey) === run) {
      writeQueues.delete(normKey);
    }
  }
}

function getRecoveryPath(): string {
  return path.join(app.getPath('userData'), 'autosave_recovery.celsketch');
}

// Single-instance lock so double-clicking a .celsketch file reuses the open window
pendingLaunchFile = extractProjectPathFromArgv(process.argv);
const gotTheLock = app.requestSingleInstanceLock();
if (!gotTheLock) {
  app.quit();
} else {
  app.on('second-instance', (_event, commandLine) => {
    const filePath = extractProjectPathFromArgv(commandLine);
    if (filePath) {
      if (mainWindow) {
        if (mainWindow.isMinimized()) mainWindow.restore();
        mainWindow.focus();
        if (mainWindow.webContents.isLoading()) {
          pendingLaunchFile = filePath;
        } else {
          mainWindow.webContents.send('file:openExternalPath', filePath);
        }
      } else {
        createEditorWindow(filePath);
      }
      return;
    }
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    } else if (launcherWindow) {
      if (launcherWindow.isMinimized()) launcherWindow.restore();
      launcherWindow.focus();
    } else {
      createLauncherWindow();
    }
  });
}

app.on('open-file', (event, filePath) => {
  event.preventDefault();
  if (mainWindow && !mainWindow.webContents.isLoading()) {
    mainWindow.webContents.send('file:openExternalPath', filePath);
  } else if (mainWindow) {
    pendingLaunchFile = filePath;
  } else {
    createEditorWindow(filePath);
  }
});

function createLauncherWindow() {
  if (launcherWindow) {
    if (launcherWindow.isMinimized()) launcherWindow.restore();
    launcherWindow.focus();
    return;
  }

  const display = mainWindow
    ? screen.getDisplayMatching(mainWindow.getBounds())
    : screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  const area = display.workArea;
  // Reference window measured at 1266 × 779 on a 1920 × 1032 work area.
  const preferredScale = Math.min(area.width / 1920, area.height / 1032);
  const scale = Math.min(Math.max(preferredScale, 700 / 1266, 480 / 779),
    area.width / 1266, area.height / 779);
  const width = Math.round(1266 * scale);
  const height = Math.round(779 * scale);
  launcherWindow = new BrowserWindow({
    width,
    height,
    x: area.x + Math.floor((area.width - width) / 2),
    y: area.y + Math.floor((area.height - height) / 2),
    minWidth: Math.min(700, width),
    minHeight: Math.min(480, height),
    show: false,
    title: 'CelSketch',
    icon: path.join(__dirname, '../dist/icon.png'),
    backgroundColor: '#0b1120',
    frame: false,
    titleBarStyle: 'hidden',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  Menu.setApplicationMenu(null);

  launcherWindow.webContents.on('will-navigate', (event, url) => {
    const isDevLocal = !app.isPackaged && url.startsWith('http://localhost:5173');
    if (!isDevLocal) {
      event.preventDefault();
    }
  });
  launcherWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://') || url.startsWith('http://')) {
      shell.openExternal(url).catch(() => {});
    }
    return { action: 'deny' };
  });

  launcherWindow.once('ready-to-show', () => {
    launcherWindow?.show();
  });

  const isDev = !app.isPackaged;
  if (isDev) {
    launcherWindow.loadURL('http://localhost:5173/?mode=launcher');
  } else {
    launcherWindow.loadFile(path.join(__dirname, '../dist/index.html'), {
      query: { mode: 'launcher' }
    });
  }

  launcherWindow.on('closed', () => {
    launcherWindow = null;
  });
}

function createEditorWindow(initialFile?: string | null) {
  if (initialFile) {
    pendingLaunchFile = initialFile;
  }

  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
    if (initialFile) {
      if (!mainWindow.webContents.isLoading()) {
        mainWindow.webContents.send('file:openExternalPath', initialFile);
        pendingLaunchFile = null;
      }
    }
    if (launcherWindow) {
      launcherWindow.close();
    }
    return;
  }

  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1024,
    minHeight: 680,
    show: false,
    title: 'CelSketch',
    icon: path.join(__dirname, '../dist/icon.png'),
    backgroundColor: '#232323',
    frame: false,
    titleBarStyle: 'hidden',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  Menu.setApplicationMenu(null);

  // Prevent accidental drag-and-drop navigation away from CelSketch
  mainWindow.webContents.on('will-navigate', (event, url) => {
    const isDevLocal = !app.isPackaged && url.startsWith('http://localhost:5173');
    if (!isDevLocal) {
      event.preventDefault();
    }
  });
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://') || url.startsWith('http://')) {
      shell.openExternal(url).catch(() => {});
    }
    return { action: 'deny' };
  });

  let shown = false;
  const revealEditor = () => {
    if (shown || !mainWindow) return;
    shown = true;
    mainWindow.maximize();
    mainWindow.show();
    if (launcherWindow) {
      launcherWindow.close();
    }
  };

  mainWindow.once('ready-to-show', revealEditor);
  setTimeout(revealEditor, 3500);

  const isDev = !app.isPackaged;
  if (isDev) {
    mainWindow.loadURL('http://localhost:5173' + (pendingLibraryAction ? '?libraryAction=1' : ''));
  } else {
    mainWindow.loadFile(path.join(__dirname, '../dist/index.html'), {query: pendingLibraryAction ? {libraryAction:'1'} : {}});
  }

  mainWindow.on('close', (event) => {
    if (forceClosing || !hasUnsavedChanges || !mainWindow) return;
    event.preventDefault();
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
    // Show our custom CelSketch UnsavedCloseModal instead of the ugly native OS dialog!
    mainWindow.webContents.send('window:requestClose');
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
    editorReady = false;
    pendingLibraryAction = null;
    forceClosing = false;
    hasUnsavedChanges = false;
    if (refWindow && !refWindow.isDestroyed()) {
      refWindow.close();
    }
  });
}

function createReferenceWindow() {
  if (refWindow && !refWindow.isDestroyed()) {
    if (refWindow.isMinimized()) refWindow.restore();
    refWindow.focus();
    return;
  }

  refWindow = new BrowserWindow({
    width: 560,
    height: 640,
    minWidth: 300,
    minHeight: 240,
    show: false,
    title: 'CelSketch — Referência',
    icon: path.join(__dirname, '../dist/icon.png'),
    backgroundColor: '#181a20',
    frame: false,
    titleBarStyle: 'hidden',
    alwaysOnTop: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  refWindow.webContents.on('will-navigate', (event, url) => {
    const isDevLocal = !app.isPackaged && url.startsWith('http://localhost:5173');
    if (!isDevLocal) {
      event.preventDefault();
    }
  });
  refWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://') || url.startsWith('http://')) {
      shell.openExternal(url).catch(() => {});
    }
    return { action: 'deny' };
  });

  refWindow.once('ready-to-show', () => {
    refWindow?.show();
  });

  const isDev = !app.isPackaged;
  if (isDev) {
    refWindow.loadURL('http://localhost:5173/?mode=reference');
  } else {
    refWindow.loadFile(path.join(__dirname, '../dist/index.html'), {
      query: { mode: 'reference' }
    });
  }

  refWindow.on('closed', () => {
    refWindow = null;
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('ref:popoutClosed');
    }
  });
}

app.whenReady().then(() => {
  if (!gotTheLock) return;
  if (pendingLaunchFile) {
    createEditorWindow(pendingLaunchFile);
  } else {
    createLauncherWindow();
  }

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createLauncherWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

// Window controls & dirty state (targets whichever window sent the IPC: Launcher or Editor)
ipcMain.handle('window:minimize', (event) => {
  const win = BrowserWindow.fromWebContents(event.sender) || mainWindow || launcherWindow;
  win?.minimize();
});
ipcMain.handle('window:maximize', (event) => {
  const win = BrowserWindow.fromWebContents(event.sender) || mainWindow;
  if (!win || !win.isMaximizable()) return false;
  if (win.isMaximized()) {
    win.unmaximize();
  } else {
    win.maximize();
  }
  return win.isMaximized();
});
ipcMain.handle('window:close', (event) => {
  const win = BrowserWindow.fromWebContents(event.sender) || mainWindow || launcherWindow;
  win?.close();
});
ipcMain.handle('window:isMaximized', (event) => {
  const win = BrowserWindow.fromWebContents(event.sender) || mainWindow;
  return win?.isMaximized() ?? false;
});
ipcMain.handle('window:setDirty', (_event, dirty: boolean) => {
  hasUnsavedChanges = Boolean(dirty);
});
ipcMain.handle('window:confirmClose', (_event, discardRecovery: boolean) => {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  forceClosing = true;
  if (discardRecovery) {
    try {
      if (fs.existsSync(getRecoveryPath())) fs.unlinkSync(getRecoveryPath());
    } catch {
      // ignore
    }
  }
  mainWindow.close();
});

// App metadata, Launcher navigation & Auto-Updater IPCs
ipcMain.handle('app:getInfo', () => ({
  version: app.getVersion(),
  installMode: detectInstallMode(),
  platform: process.platform,
  editorOpen: Boolean(mainWindow)
}));

ipcMain.handle('launcher:getPrefs', async () => readLauncherPrefs());
ipcMain.handle('launcher:setPrefs', async (_event, prefs: Partial<LauncherPrefs>) => writeLauncherPrefs(prefs));

ipcMain.handle('launcher:takeAction', event => {
  if (event.sender !== mainWindow?.webContents) return null;
  editorReady = true;
  const action = pendingLibraryAction;
  pendingLibraryAction = null;
  return action;
});
ipcMain.handle('launcher:launchEditor', (_event, opts?: { projectPath?: string | null; action?: LibraryAction }) => {
  if (!opts?.projectPath && opts?.action) {
    if (mainWindow && editorReady) mainWindow.webContents.send('launcher:action', opts.action);
    else pendingLibraryAction = opts.action;
  }
  createEditorWindow(opts?.projectPath || null);
  return { ok: true };
});

ipcMain.handle('launcher:openLauncher', () => {
  createLauncherWindow();
  return { ok: true };
});

ipcMain.handle('launcher:pickProjectFile', async (event) => {
  const win = BrowserWindow.fromWebContents(event.sender) || launcherWindow || mainWindow;
  if (!win) return { canceled: true };
  try {
    const result = await dialog.showOpenDialog(win, {
      title: 'Abrir Projeto CelSketch',
      filters: [{ name: 'CelSketch Project', extensions: ['celsketch', 'nexo', 'hrm'] }],
      properties: ['openFile']
    });
    if (result.canceled || result.filePaths.length === 0) return { canceled: true };
    return { canceled: false, filePath: result.filePaths[0] };
  } catch (err: any) {
    return { canceled: true, error: err?.message || 'Erro ao escolher arquivo' };
  }
});

ipcMain.handle('updater:check', async () => {
  const res = await checkForUpdates();
  lastUpdateCheck = res;
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('updater:statusChanged', res);
  }
  return res;
});

ipcMain.handle('updater:getLastCheck', () => lastUpdateCheck);

ipcMain.handle(
  'updater:download',
  async (
    event,
    { assetUrl, assetName, expectedSha256 }: { assetUrl: string; assetName: string; expectedSha256: string | null }
  ) => {
    const sender = event.sender;
    return downloadUpdate(assetUrl, assetName, expectedSha256, (progress) => {
      if (!sender.isDestroyed()) {
        sender.send('updater:progress', progress);
      }
    });
  }
);

ipcMain.handle('updater:cancelDownload', () => {
  cancelActiveDownload();
  return { ok: true };
});

ipcMain.handle(
  'updater:install',
  async (_event, { filePath, installMode, automatic }: { filePath: string; installMode: InstallMode; automatic?: boolean }) => {
    if (automatic && mainWindow) {
      return { ok: false, needsSave: true, error: 'A atualização será instalada ao fechar o editor.' };
    }
    if (mainWindow && hasUnsavedChanges) {
      return {
        ok: false,
        needsSave: true,
        error: 'Você tem alterações não salvas no editor do CelSketch. Salve seu projeto antes de instalar a atualização.'
      };
    }
    // Security guard: only execute update files residing strictly inside CelSketch's dedicated temp updates folder
    const updatesRoot = path.resolve(path.join(app.getPath('temp'), 'CelSketch-Updates'));
    const resolvedTarget = path.resolve(String(filePath || ''));
    if (!resolvedTarget.toLowerCase().startsWith((updatesRoot + path.sep).toLowerCase())) {
      return { ok: false, error: 'Caminho de atualização inválido.' };
    }
    const res = await installDownloadedUpdate(resolvedTarget, installMode);
    if (res.ok) {
      forceClosing = true;
      setTimeout(() => {
        app.quit();
      }, 250);
    }
    return res;
  }
);

// Launch file (double-click .celsketch)
ipcMain.handle('file:getLaunchFile', () => {
  const f = pendingLaunchFile;
  pendingLaunchFile = null;
  return f;
});

function isZipBuffer(buf: Buffer): boolean {
  return buf.length >= 4 && buf[0] === 0x50 && buf[1] === 0x4b && buf[2] === 0x03 && buf[3] === 0x04;
}

function toWritableBuffer(content: string | Uint8Array): string | Buffer {
  return typeof content === 'string' ? content : Buffer.from(content);
}

// Save Project (.celsketch) — Atomic write (supports binary ZIP v2 or legacy JSON string)
ipcMain.handle(
  'file:saveProject',
  async (
    _event,
    { content, currentPath, defaultName }: { content: string | Uint8Array; currentPath?: string | null; defaultName?: string }
  ) => {
    try {
      let filePath = currentPath;
      if (!filePath) {
        if (!mainWindow) return { canceled: true, error: 'Window unavailable' };
        const base = sanitizeFilename(defaultName || 'Untitled', 'Untitled');
        const suggested = base.toLowerCase().endsWith('.celsketch') ? base : `${base}.celsketch`;
        const result = await dialog.showSaveDialog(mainWindow, {
          title: 'Save CelSketch Project',
          defaultPath: suggested,
          filters: [{ name: 'CelSketch Project', extensions: ['celsketch'] }]
        });
        if (result.canceled || !result.filePath) return { canceled: true };
        filePath = result.filePath;
      }
      await writeFileAtomic(filePath, toWritableBuffer(content));
      fsp.unlink(getRecoveryPath()).catch(() => {});
      return { canceled: false, filePath };
    } catch (err: any) {
      return { canceled: true, error: err?.message || 'Erro ao salvar projeto' };
    }
  }
);

// Save Project As (.celsketch) — Atomic write
ipcMain.handle(
  'file:saveProjectAs',
  async (_event, { content, defaultName }: { content: string | Uint8Array; defaultName?: string }) => {
    try {
      if (!mainWindow) return { canceled: true, error: 'Window unavailable' };
      const base = sanitizeFilename(defaultName || 'Untitled', 'Untitled');
      const suggested = base.toLowerCase().endsWith('.celsketch') ? base : `${base}.celsketch`;
      const result = await dialog.showSaveDialog(mainWindow, {
        title: 'Save CelSketch Project As',
        defaultPath: suggested,
        filters: [{ name: 'CelSketch Project', extensions: ['celsketch'] }]
      });
      if (result.canceled || !result.filePath) return { canceled: true };
      await writeFileAtomic(result.filePath, toWritableBuffer(content));
      fsp.unlink(getRecoveryPath()).catch(() => {});
      return { canceled: false, filePath: result.filePath };
    } catch (err: any) {
      return { canceled: true, error: err?.message || 'Erro ao salvar projeto' };
    }
  }
);

// Auto-Save: when the project already has a real path on disk, performs an atomic Ctrl+S directly to it!
// For brand-new unsaved scenes (no path yet), safely writes to crash-recovery backup in userData.
ipcMain.handle(
  'file:autoSave',
  async (_event, { content, currentPath }: { content: string | Uint8Array; currentPath?: string | null }) => {
    try {
      const buf = toWritableBuffer(content);
      if (currentPath && typeof currentPath === 'string' && currentPath.trim().length > 0) {
        await writeFileAtomic(currentPath, buf);
        fsp.unlink(getRecoveryPath()).catch(() => {});
        return { ok: true, filePath: currentPath, savedToProject: true };
      }
      const targetPath = getRecoveryPath();
      await writeFileAtomic(targetPath, buf);
      return { ok: true, filePath: targetPath, savedToProject: false };
    } catch (err: any) {
      return { ok: false, error: err?.message || 'Auto-save failed' };
    }
  }
);

// Check / read / clear crash-recovery backup (supports both ZIP v2 and legacy UTF-8 JSON)
ipcMain.handle('file:checkRecovery', async () => {
  try {
    const recoveryPath = getRecoveryPath();
    const stat = await fsp.stat(recoveryPath);
    const buf = await fsp.readFile(recoveryPath);
    if (isZipBuffer(buf)) {
      return { exists: true, mtimeMs: stat.mtimeMs, bytes: new Uint8Array(buf), filePath: recoveryPath };
    }
    return { exists: true, mtimeMs: stat.mtimeMs, content: buf.toString('utf-8'), filePath: recoveryPath };
  } catch {
    return { exists: false };
  }
});

ipcMain.handle('file:clearRecovery', async () => {
  try {
    await fsp.unlink(getRecoveryPath());
  } catch {
    // ignore if absent
  }
  return { ok: true };
});

// Open Project (.celsketch)
ipcMain.handle('file:openProject', async () => {
  try {
    if (!mainWindow) return { canceled: true, error: 'Window unavailable' };
    const result = await dialog.showOpenDialog(mainWindow, {
      title: 'Open CelSketch Project',
      filters: [{ name: 'CelSketch Project', extensions: ['celsketch', 'nexo', 'hrm'] }],
      properties: ['openFile']
    });
    if (result.canceled || result.filePaths.length === 0) return { canceled: true };
    const filePath = result.filePaths[0];
    const buf = await fsp.readFile(filePath);
    if (isZipBuffer(buf)) {
      return { canceled: false, filePath, bytes: new Uint8Array(buf) };
    }
    return { canceled: false, filePath, content: buf.toString('utf-8') };
  } catch (err: any) {
    return { canceled: true, error: err?.message || 'Erro ao abrir projeto' };
  }
});

// Open Project by exact path (Recent Projects / Explorer double-click)
ipcMain.handle('file:openProjectByPath', async (_event, { filePath }: { filePath: string }) => {
  try {
    if (!filePath) return { canceled: true, error: 'Caminho inválido' };
    const buf = await fsp.readFile(filePath);
    if (isZipBuffer(buf)) {
      return { canceled: false, filePath, bytes: new Uint8Array(buf) };
    }
    return { canceled: false, filePath, content: buf.toString('utf-8') };
  } catch (err: any) {
    return { canceled: true, error: err?.code === 'ENOENT' ? 'Arquivo não encontrado' : (err?.message || 'Erro ao ler arquivo') };
  }
});

// Import external drawing/animation files (.psd, .kra, .clip, .png, .jpg, .webp, .svg)
ipcMain.handle('file:importExternal', async () => {
  try {
    if (!mainWindow) return { canceled: true, error: 'Window unavailable' };
    const result = await dialog.showOpenDialog(mainWindow, {
      title: 'Import Artwork (.psd, .kra, .clip, .png, .jpg, .webp, .svg)',
      filters: [
        { name: 'All Supported Artwork', extensions: ['psd', 'kra', 'clip', 'png', 'jpg', 'jpeg', 'webp', 'bmp', 'svg'] },
        { name: 'Layered Projects (PSD / KRA / CLIP)', extensions: ['psd', 'kra', 'clip'] },
        { name: 'Images (PNG / JPG / WEBP / SVG)', extensions: ['png', 'jpg', 'jpeg', 'webp', 'bmp', 'svg'] }
      ],
      properties: ['openFile']
    });
    if (result.canceled || result.filePaths.length === 0) return { canceled: true };
    const filePath = result.filePaths[0];
    const ext = path.extname(filePath).toLowerCase().replace('.', '');
    const bytes = await fsp.readFile(filePath);
    return { canceled: false, filePath, ext, bytes: new Uint8Array(bytes) };
  } catch (err: any) {
    return { canceled: true, error: err?.message || 'Erro ao importar arquivo' };
  }
});

// Import audio file (.mp3, .wav, .ogg, .m4a) for Timeline lip-sync
ipcMain.handle('file:importAudio', async () => {
  try {
    if (!mainWindow) return { canceled: true, error: 'Window unavailable' };
    const result = await dialog.showOpenDialog(mainWindow, {
      title: 'Import Audio Track (.mp3, .wav, .ogg, .m4a)',
      filters: [{ name: 'Audio Files', extensions: ['mp3', 'wav', 'ogg', 'm4a'] }],
      properties: ['openFile']
    });
    if (result.canceled || result.filePaths.length === 0) return { canceled: true };
    const filePath = result.filePaths[0];
    const name = path.basename(filePath);
    const bytes = await fsp.readFile(filePath);
    return { canceled: false, filePath, name, bytes: new Uint8Array(bytes) };
  } catch (err: any) {
    return { canceled: true, error: err?.message || 'Erro ao importar áudio' };
  }
});

// Reload audio by saved file path when reopening a project
ipcMain.handle('file:readAudioByPath', async (_event, { filePath }: { filePath: string }) => {
  try {
    if (!filePath) return { canceled: true, error: 'Caminho inválido' };
    const bytes = await fsp.readFile(filePath);
    return { canceled: false, filePath, name: path.basename(filePath), bytes: new Uint8Array(bytes) };
  } catch (err: any) {
    return { canceled: true, error: err?.message || 'Áudio não encontrado' };
  }
});

// Export Single PNG
ipcMain.handle('file:exportPng', async (_event, { dataUrl, defaultName }: { dataUrl: string; defaultName: string }) => {
  try {
    if (!mainWindow) return { canceled: true, error: 'Window unavailable' };
    const safeName = sanitizeFilename(defaultName || 'frame_0001.png', 'frame_0001.png');
    const result = await dialog.showSaveDialog(mainWindow, {
      title: 'Export Frame as PNG',
      defaultPath: safeName,
      filters: [{ name: 'PNG Image', extensions: ['png'] }]
    });
    if (result.canceled || !result.filePath) return { canceled: true };
    const base64Data = dataUrl.replace(/^data:image\/png;base64,/, '');
    await writeFileAtomic(result.filePath, Buffer.from(base64Data, 'base64'));
    return { canceled: false, filePath: result.filePath };
  } catch (err: any) {
    return { canceled: true, error: err?.message || 'Erro ao exportar PNG' };
  }
});

// Pick directory for PNG Sequence or Auto-Rec Process Folder
ipcMain.handle('file:pickDirectory', async (_event, title?: string) => {
  try {
    if (!mainWindow) return { canceled: true, error: 'Window unavailable' };
    const result = await dialog.showOpenDialog(mainWindow, {
      title: title || 'Selecionar Pasta',
      properties: ['openDirectory', 'createDirectory']
    });
    if (result.canceled || result.filePaths.length === 0) return { canceled: true };
    return { canceled: false, dirPath: result.filePaths[0] };
  } catch (err: any) {
    return { canceled: true, error: err?.message || 'Erro ao selecionar pasta' };
  }
});

// Inspect existing Auto-Rec folder so step_XXXX.jpg continues instead of overwriting step_0001.jpg
ipcMain.handle('file:getNextStepNumber', async (_event, { dirPath, subFolder }: { dirPath: string; subFolder: string }) => {
  try {
    const resolvedBase = path.resolve(dirPath);
    const resolvedSub = path.resolve(resolvedBase, sanitizeFilename(subFolder, 'Scene'));
    if (!resolvedSub.startsWith(resolvedBase)) return 1;
    const entries = await fsp.readdir(resolvedSub);
    let maxStep = 0;
    for (const name of entries) {
      const m = /^step_(\d+)\.(jpg|jpeg|png)$/i.exec(name);
      if (m) {
        const num = parseInt(m[1], 10);
        if (num > maxStep) maxStep = num;
      }
    }
    return maxStep + 1;
  } catch {
    return 1;
  }
});

// Write a single frame PNG/JPG to a chosen directory (path-traversal safe!)
ipcMain.handle('file:writeFrameToDir', async (_event, { dirPath, name, dataUrl }: { dirPath: string; name: string; dataUrl: string }) => {
  try {
    const resolvedBase = path.resolve(dirPath);
    const fullPath = path.resolve(resolvedBase, name);
    if (!fullPath.startsWith(resolvedBase + path.sep) && fullPath !== resolvedBase) {
      return { ok: false, error: 'Invalid target path' };
    }
    await fsp.mkdir(path.dirname(fullPath), { recursive: true });
    const base64Data = dataUrl.replace(/^data:image\/[a-zA-Z0-9.+-]+;base64,/, '');
    await fsp.writeFile(fullPath, Buffer.from(base64Data, 'base64'));
    return { ok: true, fullPath };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Erro ao gravar frame' };
  }
});

// Save binary file (GIF / MP4 / WebM)
ipcMain.handle(
  'file:saveBinaryFile',
  async (
    _event,
    { defaultName, filterName, extensions, bytes }: { defaultName: string; filterName: string; extensions: string[]; bytes: Uint8Array }
  ) => {
    try {
      if (!mainWindow) return { canceled: true, error: 'Window unavailable' };
      const safeName = sanitizeFilename(defaultName || 'export', 'export');
      const result = await dialog.showSaveDialog(mainWindow, {
        title: `Export ${filterName}`,
        defaultPath: safeName,
        filters: [{ name: filterName, extensions }]
      });
      if (result.canceled || !result.filePath) return { canceled: true };
      await writeFileAtomic(result.filePath, Buffer.from(bytes));
      return { canceled: false, filePath: result.filePath };
    } catch (err: any) {
      return { canceled: true, error: err?.message || 'Erro ao salvar arquivo' };
    }
  }
);

// Open exported folder or file in Explorer (safely routes http/https URLs to openExternal)
ipcMain.handle('shell:openPath', async (_event, targetPath: string) => {
  if (!targetPath) return;
  if (/^https?:\/\//i.test(targetPath)) {
    await shell.openExternal(targetPath);
    return;
  }
  await shell.openPath(targetPath);
});

ipcMain.handle('shell:openExternal', async (_event, url: string) => {
  if (!url || !/^https?:\/\//i.test(url)) return;
  await shell.openExternal(url);
});

// PureRef-style Standalone Multi-Monitor Reference Window IPCs
ipcMain.handle('ref:openPopout', () => {
  createReferenceWindow();
  return { ok: true };
});

ipcMain.handle('ref:closePopout', () => {
  if (refWindow && !refWindow.isDestroyed()) {
    refWindow.close();
  }
  return { ok: true };
});

ipcMain.handle('ref:setAlwaysOnTop', (_event, flag: boolean) => {
  if (refWindow && !refWindow.isDestroyed()) {
    refWindow.setAlwaysOnTop(Boolean(flag));
  }
  return { ok: true };
});

ipcMain.handle('ref:setWindowOpacity', (_event, alpha: number) => {
  if (refWindow && !refWindow.isDestroyed()) {
    const clamped = Math.max(0.2, Math.min(1, Number(alpha) || 1));
    refWindow.setOpacity(clamped);
  }
  return { ok: true };
});

ipcMain.handle('ref:pickColor', (_event, hex: string) => {
  if (typeof hex === 'string' && mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('ref:colorPicked', hex);
  }
  return { ok: true };
});

ipcMain.handle('ref:setBoardState', (event, json: string) => {
  if (typeof json === 'string') {
    sharedRefBoardJson = json;
    // Relay cleanly to the OTHER window (Editor <-> Popped-out Reference Window) without echoing back!
    if (mainWindow && !mainWindow.isDestroyed() && event.sender !== mainWindow.webContents) {
      mainWindow.webContents.send('ref:boardUpdated', json);
    }
    if (refWindow && !refWindow.isDestroyed() && event.sender !== refWindow.webContents) {
      refWindow.webContents.send('ref:boardUpdated', json);
    }
  }
  return { ok: true };
});

ipcMain.handle('ref:getBoardState', () => {
  return sharedRefBoardJson;
});

// List installed system font families on the user's PC (cached!)
let cachedSystemFonts: string[] | null = null;
ipcMain.handle('system:listFonts', async () => {
  if (cachedSystemFonts) return cachedSystemFonts;
  const fallback = [
    'Segoe UI',
    'Arial',
    'Calibri',
    'Cambria',
    'Comic Sans MS',
    'Consolas',
    'Courier New',
    'Georgia',
    'Impact',
    'Tahoma',
    'Times New Roman',
    'Trebuchet MS',
    'Verdana'
  ];
  if (process.platform !== 'win32') {
    cachedSystemFonts = fallback;
    return cachedSystemFonts;
  }
  return new Promise<string[]>((resolve) => {
    execFile(
      'powershell.exe',
      [
        '-NoProfile',
        '-Command',
        'Add-Type -AssemblyName System.Drawing; (New-Object System.Drawing.Text.InstalledFontCollection).Families | ForEach-Object { $_.Name }'
      ],
      { timeout: 6000, maxBuffer: 1024 * 1024 },
      (err, stdout) => {
        if (err || !stdout) {
          cachedSystemFonts = fallback;
          resolve(fallback);
          return;
        }
        const list = Array.from(
          new Set(
            stdout
              .split(/\r?\n/)
              .map((s) => s.trim())
              .filter(Boolean)
          )
        ).sort((a, b) => a.localeCompare(b));
        cachedSystemFonts = list.length > 0 ? list : fallback;
        resolve(cachedSystemFonts);
      }
    );
  });
});
