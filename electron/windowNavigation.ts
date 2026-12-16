import { app, shell, type BrowserWindow } from 'electron';

export function restrictNavigation(win: BrowserWindow) {
  // Prevent accidental drag-and-drop navigation away from CelSketch
  win.webContents.on('will-navigate', (event, url) => {
    const isDevLocal = !app.isPackaged && url.startsWith('http://localhost:5173');
    if (!isDevLocal) {
      event.preventDefault();
    }
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://') || url.startsWith('http://')) {
      shell.openExternal(url).catch(() => {});
    }
    return { action: 'deny' };
  });
}
