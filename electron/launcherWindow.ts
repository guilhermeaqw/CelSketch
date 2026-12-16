import { app, BrowserWindow, Menu, screen } from 'electron';
import * as path from 'path';
import { launcherPlacement, rememberLauncher } from './launcherPlacement';
import { restrictNavigation } from './windowNavigation';

export function createLauncher(editor: () => BrowserWindow | null) {
  let launcherWindow: BrowserWindow | null = null;

  function open() {
    if (launcherWindow) {
      if (launcherWindow.isMinimized()) launcherWindow.restore();
      launcherWindow.focus();
      return;
    }

    const mainWindow = editor();
    const display = mainWindow
      ? screen.getDisplayMatching(mainWindow.getBounds())
      : screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
    const placement = launcherPlacement(display);
    const {width, height} = placement.bounds;
    launcherWindow = new BrowserWindow({
      ...placement.bounds,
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

    restrictNavigation(launcherWindow);

    rememberLauncher(launcherWindow, placement);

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

  return { current: () => launcherWindow, open };
}
