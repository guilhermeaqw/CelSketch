import { registerMonitor } from './monitor';
import { ipcMain, shell } from 'electron';
import { listSystemFonts } from './systemFonts';

export function registerShellIpc() {
  registerMonitor();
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

  ipcMain.handle('system:listFonts', listSystemFonts);
}
