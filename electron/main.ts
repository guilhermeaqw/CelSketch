import { installDiagnostics } from './diagnostics';
import { registerFileIpc } from './fileIpc';
import { createLauncher } from './launcherWindow';
import { registerShellIpc } from './shellIpc';
import { readLauncherPrefs, writeLauncherPrefs, type LauncherPrefs } from './launcherPrefs';
import { referenceWindow } from './referenceWindow';
import { restrictNavigation } from './windowNavigation';
import { consumeResume, PROJECT_EXTS } from './updateResume';
import { editorPlacement, rememberEditor } from './editorPlacement';
import { pathToFileURL } from 'node:url';
import * as recentBoards from './recentReferenceProjects';
import { registerWindowIpc } from './windowIpc';
import { RecoveryStore } from './recovery';
import type { LibraryAction } from './libraryAction';
import { app, BrowserWindow, ipcMain, dialog, Menu, screen } from 'electron';
import * as path from 'path';
import * as fs from 'fs';
import { detectInstallMode } from './updater';
import { registerUpdateIpc } from './updateIpc';

// Stable GPU acceleration (avoid enable-zero-copy which causes 2D canvas context loss/blanking on Windows Electron 33)
app.commandLine.appendSwitch('enable-gpu-rasterization');
app.commandLine.appendSwitch('enable-accelerated-2d-canvas');
app.commandLine.appendSwitch('disable-renderer-backgrounding');
let mainWindow: BrowserWindow | null = null;
let hasUnsavedChanges = false;
let forceClosing = false;

let pendingLibraryAction: LibraryAction | null = null;
let editorReady = false;
let pendingLaunchFile: string | null = null;

const resumeMarker = path.join(app.getPath('userData'), 'resume-after-update.json');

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
const recovery = new RecoveryStore(app.getPath('userData'));

function isEditor(event: Electron.IpcMainInvokeEvent) {
  return mainWindow && !mainWindow.isDestroyed() && event.sender === mainWindow.webContents &&
    event.senderFrame === event.sender.mainFrame;
}
const launcher = createLauncher(() => mainWindow);

// Single-instance lock so double-clicking a .celsketch file reuses the open window
pendingLaunchFile = extractProjectPathFromArgv(process.argv);
const gotTheLock = app.requestSingleInstanceLock();
if (!gotTheLock) {
  app.quit();
} else {
  installDiagnostics(app);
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
    } else {
      launcher.open();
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
function createEditorWindow(initialFile?: string | null) {
  updates.editorOpened();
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
    launcher.current()?.close();
    return;
  }

  const editorFile = path.join(app.getPath('userData'), 'editor-window.json');
  const launcherWindow = launcher.current();
  const fallback = launcherWindow && !launcherWindow.isDestroyed()
    ? screen.getDisplayMatching(launcherWindow.getBounds())
    : screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  const initial = editorPlacement(editorFile, screen.getAllDisplays(), fallback);
  mainWindow = new BrowserWindow({
    ...initial.bounds,
    minWidth: Math.min(1024, initial.bounds.width),
    minHeight: Math.min(680, initial.bounds.height),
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

  restrictNavigation(mainWindow);

  const editor = mainWindow;
  let shown = false;
  const revealEditor = () => {
    if (shown || mainWindow !== editor || editor.isDestroyed()) return;
    shown = true;
    if (initial.maximized) editor.maximize();
    if (initial.fullscreen) editor.setFullScreen(true);
    editor.show();
    launcher.current()?.close();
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
    if (forceClosing || !mainWindow || mainWindow.webContents.isCrashed()) return;
    // Once the renderer is ready, even saved scenes can have pending captures.
    if (!editorReady && !hasUnsavedChanges) return;
    event.preventDefault();
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
    mainWindow.webContents.send('window:requestClose');
  });
  rememberEditor(editor, editorFile, initial, bounds => screen.getDisplayMatching(bounds).id);

  mainWindow.on('closed', () => {
    mainWindow = null;
    void recovery.run(() => recovery.endSession());
    editorReady = false;
    pendingLibraryAction = null;
    forceClosing = false;
    hasUnsavedChanges = false;
    const refWindow = reference.current();
    if (refWindow && !refWindow.isDestroyed()) {
      refWindow.close();
    }
  });
}

const reference = referenceWindow(() => mainWindow);

app.whenReady().then(() => {
  if (!gotTheLock) return;
  pendingLaunchFile = consumeResume(resumeMarker, app.getVersion(), pendingLaunchFile);
  if (pendingLaunchFile) {
    createEditorWindow(pendingLaunchFile);
  } else {
    launcher.open();
  }

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) launcher.open();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

registerWindowIpc(ipcMain, {
  recentBoards, transferReference:reference.transfer,
  window: role => role === 'editor' ? mainWindow : role === 'launcher' ? launcher.current() : reference.current(),
  entryUrl: app.isPackaged
    ? pathToFileURL(path.join(__dirname, '../dist/index.html')).href
    : 'http://localhost:5173/',
  recovery,
  setDirty: dirty => { hasUnsavedChanges = dirty; },
  closing: () => forceClosing,
  closeEditor: (win, file) => {
    updates.editorClosing(file);
    forceClosing = true;
    win.close();
  },
  openReference: reference.open,
  selectReferenceProject: reference.selectProject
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
ipcMain.handle('launcher:launchEditor', (_event, opts?: { projectPath?: string | null; action?: LibraryAction; reviewUpdate?: boolean }) => {
  if (opts?.reviewUpdate) updates.requestReview();
  if (!opts?.projectPath && opts?.action) {
    if (mainWindow && editorReady) mainWindow.webContents.send('launcher:action', opts.action);
    else pendingLibraryAction = opts.action;
  }
  createEditorWindow(opts?.projectPath || null);
  return { ok: true };
});

ipcMain.handle('launcher:openLauncher', (event, version?:string) => {
  if (version && isEditor(event)) updates.approve(version);
  launcher.open();
  return { ok: true };
});

ipcMain.handle('launcher:pickProjectFile', async (event) => {
  const win = BrowserWindow.fromWebContents(event.sender) || launcher.current() || mainWindow;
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

const updates = registerUpdateIpc({
  editor: () => mainWindow,
  launcher: launcher.current,
  prepareQuit: () => { forceClosing = true; }
}, resumeMarker);
registerFileIpc({
  launcher:launcher.current,
  editor: () => mainWindow,
  isEditor,
  closing: () => forceClosing,
  recovery,
  takeLaunchFile() {
    const file = pendingLaunchFile;
    pendingLaunchFile = null;
    return file;
  }
});

registerShellIpc();
