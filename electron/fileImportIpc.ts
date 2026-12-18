import { dialog, ipcMain, type BrowserWindow } from 'electron';
import { promises as fsp } from 'fs';
import * as path from 'path';

function isZipBuffer(buf: Buffer): boolean {
  return buf.length >= 4 && buf[0] === 0x50 && buf[1] === 0x4b && buf[2] === 0x03 && buf[3] === 0x04;
}

function projectContent(filePath: string, buf: Buffer) {
  if (isZipBuffer(buf)) {
    return { canceled: false, filePath, bytes: new Uint8Array(buf) };
  }
  return { canceled: false, filePath, content: buf.toString('utf-8') };
}

export function registerFileImportIpc(editor: () => BrowserWindow | null) {
  ipcMain.handle('file:projectDates', async (_, filePath: string) => {
    if (typeof filePath !== 'string' || !path.isAbsolute(filePath) ||
        !['.celsketch', '.nexo', '.hrm'].includes(path.extname(filePath).toLowerCase())) return null;
    try {
      const stat = await fsp.stat(filePath);
      if (!stat.isFile()) return null;
      return { created: stat.birthtimeMs > 0 ? stat.birthtimeMs : null, modified: stat.mtimeMs };
    } catch {
      return null;
    }
  });

  // Open Project (.celsketch)
  ipcMain.handle('file:openProject', async () => {
    try {
      const mainWindow = editor();
      if (!mainWindow) return { canceled: true, error: 'Window unavailable' };
      const result = await dialog.showOpenDialog(mainWindow, {
        title: 'Open CelSketch Project',
        filters: [{ name: 'CelSketch Project', extensions: ['celsketch', 'nexo', 'hrm'] }],
        properties: ['openFile']
      });
      if (result.canceled || result.filePaths.length === 0) return { canceled: true };
      const filePath = result.filePaths[0];
      const buf = await fsp.readFile(filePath);
      return projectContent(filePath, buf);
    } catch (err: any) {
      return { canceled: true, error: err?.message || 'Erro ao abrir projeto' };
    }
  });

  // Open Project by exact path (Recent Projects / Explorer double-click)
  ipcMain.handle('file:openProjectByPath', async (_event, { filePath }: { filePath: string }) => {
    try {
      if (!filePath) return { canceled: true, error: 'Caminho inválido' };
      const buf = await fsp.readFile(filePath);
      return projectContent(filePath, buf);
    } catch (err: any) {
      return { canceled: true, error: err?.code === 'ENOENT' ? 'Arquivo não encontrado' : (err?.message || 'Erro ao ler arquivo') };
    }
  });

  // Import external drawing/animation files (.psd, .kra, .clip, .png, .jpg, .webp, .svg)
  ipcMain.handle('file:importExternal', async () => {
    try {
      const mainWindow = editor();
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
      const mainWindow = editor();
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
}
