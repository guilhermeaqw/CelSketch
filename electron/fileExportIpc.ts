import { dialog, ipcMain, type BrowserWindow } from 'electron';
import { writeFileAtomic } from './atomicFileWriter';
import { toWritableBuffer } from './writableBuffer';

export function registerFileExportIpc(
  editor: () => BrowserWindow | null,
  sanitizeFilename: (name: string, fallback: string) => string
) {
  // Export Single PNG
  ipcMain.handle('file:exportPng', async (_event, { dataUrl, defaultName }: { dataUrl: string; defaultName: string }) => {
    try {
      const mainWindow = editor();
      if (!mainWindow) return { canceled: true, error: 'Window unavailable' };
      const safeName = sanitizeFilename(defaultName || 'frame_0001.png', 'frame_0001.png');
      const result = await dialog.showSaveDialog(mainWindow, {
        title: 'Export Frame as PNG',
        defaultPath: safeName,
        filters: [{ name: 'PNG Image', extensions: ['png'] }]
      });
      if (result.canceled || !result.filePath) return { canceled: true };
      // Slice, not replace: stripping the prefix must not copy the whole
      // base64 payload. Non-PNG input decodes exactly as before.
      const prefix = 'data:image/png;base64,';
      const base64Data = dataUrl.startsWith(prefix) ? dataUrl.slice(prefix.length) : dataUrl;
      await writeFileAtomic(result.filePath, Buffer.from(base64Data, 'base64'));
      return { canceled: false, filePath: result.filePath };
    } catch (err: any) {
      return { canceled: true, error: err?.message || 'Erro ao exportar PNG' };
    }
  });

  // Pick directory for PNG Sequence or Auto-Rec Process Folder
  ipcMain.handle('file:pickDirectory', async (_event, title?: string) => {
    try {
      const mainWindow = editor();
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

  // Save binary file (GIF / MP4 / WebM)
  ipcMain.handle(
    'file:saveBinaryFile',
    async (
      _event,
      { defaultName, filterName, extensions, bytes }: { defaultName: string; filterName: string; extensions: string[]; bytes: Uint8Array }
    ) => {
      try {
        const mainWindow = editor();
        if (!mainWindow) return { canceled: true, error: 'Window unavailable' };
        const safeName = sanitizeFilename(defaultName || 'export', 'export');
        const result = await dialog.showSaveDialog(mainWindow, {
          title: `Export ${filterName}`,
          defaultPath: safeName,
          filters: [{ name: filterName, extensions }]
        });
        if (result.canceled || !result.filePath) return { canceled: true };
        await writeFileAtomic(result.filePath, toWritableBuffer(bytes));
        return { canceled: false, filePath: result.filePath };
      } catch (err: any) {
        return { canceled: true, error: err?.message || 'Erro ao salvar arquivo' };
      }
    }
  );
}
