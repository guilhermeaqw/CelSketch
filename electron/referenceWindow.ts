import { app, BrowserWindow, screen } from 'electron';
import * as path from 'path';
import { referenceBounds, referencePlacements } from './referencePlacement';
import { restrictNavigation } from './windowNavigation';

export function referenceWindow(editor: () => BrowserWindow | null) {
  let refWindow: BrowserWindow | null = null;
  const placements = referencePlacements(path.join(app.getPath('userData'), 'reference-windows.json'));
  function rememberReference() {
    if (refWindow && !refWindow.isDestroyed()) {
      placements.remember(refWindow, screen.getDisplayMatching(refWindow.getNormalBounds()).id);
    }
  }

  function restoreReference(win: BrowserWindow, center = false) {
    const mainWindow = editor();
    const fallback = mainWindow && !mainWindow.isDestroyed()
      ? screen.getDisplayMatching(mainWindow.getBounds()) : screen.getPrimaryDisplay();
    const normal = win.getNormalBounds();
    const saved = center ? { ...normal, monitor: fallback.id, maximized: false } : placements.current();
    if (win.isMinimized()) win.restore();
    if (win.isMaximized()) win.unmaximize();
    win.setBounds(referenceBounds(saved, screen.getAllDisplays(), fallback, center));
    if (saved?.maximized === true) win.maximize();
  }

  function createReferenceWindow() {
    if (refWindow && !refWindow.isDestroyed()) {
      restoreReference(refWindow, true);
      refWindow.show();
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

    restrictNavigation(refWindow);

    const win = refWindow;
    const recoverPosition = () => {
      if (win.isDestroyed() || win.isMinimized()) return;
      const { x, y, width } = win.getBounds();
      const reachable = screen.getAllDisplays().some(({ workArea: a }) =>
        y >= a.y && y + 30 <= a.y + a.height &&
        Math.min(x + width, a.x + a.width) - Math.max(x, a.x) >= 80
      );
      if (!reachable) restoreReference(win, true);
    };
    win.on('restore', () => setImmediate(recoverPosition));
    screen.on('display-removed', recoverPosition);
    screen.on('display-metrics-changed', recoverPosition);
    win.once('ready-to-show', () => {
      restoreReference(win);
      win.show();
    });
    let positionTimer:ReturnType<typeof setTimeout>|undefined;
    const schedulePlacement=()=>{
      clearTimeout(positionTimer);
      positionTimer=setTimeout(()=>{
        if(win===refWindow && !win.isDestroyed() && !win.isMinimized())rememberReference();
      },400);
    };
    win.on('moved',schedulePlacement);
    win.on('resized',schedulePlacement);
    win.on('close', rememberReference);

    const isDev = !app.isPackaged;
    if (isDev) {
      refWindow.loadURL('http://localhost:5173/?mode=reference');
    } else {
      refWindow.loadFile(path.join(__dirname, '../dist/index.html'), {
        query: { mode: 'reference' }
      });
    }

    win.on('closed', () => {
      clearTimeout(positionTimer);
      screen.off('display-removed', recoverPosition);
      screen.off('display-metrics-changed', recoverPosition);
      refWindow = null;
      const mainWindow = editor();
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('ref:popoutClosed');
      }
    });
  }

  return {
    current: () => refWindow,
    transfer(win:BrowserWindow){
      const target=screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
      if(target.id===screen.getDisplayMatching(win.getBounds()).id)return;
      const full=win.isFullScreen();
      const maximized=win.isMaximized();
      const move=()=>{
        if(win.isDestroyed())return;
        const normal=win.getNormalBounds();
        const {x,y,width,height}=target.workArea;
        const w=Math.min(width,normal.width),h=Math.min(height,normal.height);
        if(win.isMaximized())win.unmaximize();
        win.setBounds({x:x+Math.floor((width-w)/2),y:y+Math.floor((height-h)/2),width:w,height:h},false);
        if(maximized)win.maximize();
        if(full)win.setFullScreen(true);
      };
      if(full){
        win.once('leave-full-screen',move);
        win.setFullScreen(false);
      }else move();
    },
    open: createReferenceWindow,
    selectProject(id: string, file: string | null) {
      if (placements.select(id, file, rememberReference) && refWindow && !refWindow.isDestroyed()) {
        restoreReference(refWindow);
      }
    }
  };
}
