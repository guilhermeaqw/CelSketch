import { writeBatch, type BatchFile } from './batchFiles';
import { ipcMain, dialog, type BrowserWindow } from 'electron';
import type { RecoveryStore } from './recovery';
import { registerFrameIpc } from './frameIpc';
import { registerFileImportIpc } from './fileImportIpc';
import { registerFileExportIpc } from './fileExportIpc';
import { imageBytes, psdBytes, saveFormat } from './saveTarget';
import { writeFileAtomic } from './atomicFileWriter';
import { registerRecoveryIpc } from './recoveryIpc';
import { toWritableBuffer } from './writableBuffer';

function sanitizeFilename(name: string, fallback = 'Untitled'): string {
  const cleaned = (name || '').replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').trim();
  return cleaned || fallback;
}

interface FileIpcOptions {
  launcher:()=>BrowserWindow|null;
  editor: () => BrowserWindow | null;
  isEditor: (event: Electron.IpcMainInvokeEvent) => boolean | null;
  closing: () => boolean;
  takeLaunchFile: () => string | null;
  recovery: RecoveryStore;
}

export function registerFileIpc({ launcher, editor, isEditor, closing, takeLaunchFile, recovery }: FileIpcOptions) {
  ipcMain.handle('file:createBatch',async(event,files:BatchFile[])=>{
    const win=launcher();
    if(!win||win.webContents!==event.sender||event.senderFrame!==event.sender.mainFrame||!Array.isArray(files))return null;
    const result=await dialog.showOpenDialog(win,{title:'Salvar projetos em',properties:['openDirectory','createDirectory']});
    if(result.canceled||!result.filePaths[0])return null;
    return writeBatch(result.filePaths[0],files);
  });
  ipcMain.handle('file:getLaunchFile', () => takeLaunchFile());

  // Select the destination before encoding. Only the exact confirmed path may receive a copy.
  const copyTargets = new Map<string, number>();
  ipcMain.handle('file:pickSaveTarget', async (event, name: string) => {
    try {
      const mainWindow = editor();
      if (!mainWindow || !isEditor(event) || closing()) return { error: 'Editor indisponível.' };
      const base = sanitizeFilename(name).replace(/\.(celsketch|nexo|hrm|png|jpe?g|psd)$/i, '');
      const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, {
        title: 'Salvar como',
        defaultPath: base + '.celsketch',
        filters: [
          { name: 'Projeto CelSketch', extensions: ['celsketch'] },
          { name: 'Imagem PNG do quadro', extensions: ['png'] },
          { name: 'Imagem JPEG do quadro', extensions: ['jpg', 'jpeg'] },
          { name: 'Photoshop PSD do quadro (camadas)', extensions: ['psd'] }
        ]
      });
      if (canceled || !filePath) return {};
      const format = saveFormat(filePath);
      if (format !== 'project') {
        for (const [key, expiry] of copyTargets) if (expiry < Date.now()) copyTargets.delete(key);
        copyTargets.set(filePath, Date.now() + 300000);
      }
      return { filePath, format };
    } catch (err: any) {
      return { error: err.message };
    }
  });

  ipcMain.handle('file:saveImageCopy', async (event, filePath: string, dataUrl: string) => {
    try {
      if (!isEditor(event) || closing() || (copyTargets.get(filePath) ?? 0) < Date.now()) {
        return { ok: false, error: 'Destino da cópia indisponível.' };
      }
      copyTargets.delete(filePath);
      await writeFileAtomic(filePath, imageBytes(filePath, dataUrl));
      return { ok: true };
    } catch (err: any) {
      return { ok: false, error: err.message };
    }
  });

  // Same one-time confirmed destination as the image copy, for the layered
  // PSD of the current frame: no second save dialog after encoding.
  ipcMain.handle('file:saveBinaryCopy', async (event, filePath: string, bytes: Uint8Array) => {
    try {
      if (!isEditor(event) || closing() || (copyTargets.get(filePath) ?? 0) < Date.now()) {
        return { ok: false, error: 'Destino da cópia indisponível.' };
      }
      copyTargets.delete(filePath);
      await writeFileAtomic(filePath, psdBytes(filePath, bytes));
      return { ok: true };
    } catch (err: any) {
      return { ok: false, error: err.message };
    }
  });

  async function saveProject(
    content: string | Uint8Array,
    defaultName: string | undefined,
    currentPath: string | null | undefined,
    title: string
  ) {
    try {
      let filePath = currentPath;
      if (!filePath) {
        const mainWindow = editor();
        if (!mainWindow) return { canceled: true, error: 'Window unavailable' };
        const base = sanitizeFilename(defaultName || 'Untitled', 'Untitled');
        const suggested = base.toLowerCase().endsWith('.celsketch') ? base : `${base}.celsketch`;
        const result = await dialog.showSaveDialog(mainWindow, {
          title,
          defaultPath: suggested,
          filters: [{ name: 'CelSketch Project', extensions: ['celsketch'] }]
        });
        if (result.canceled || !result.filePath) return { canceled: true };
        filePath = result.filePath;
      }
      await writeFileAtomic(filePath, toWritableBuffer(content));
      return { canceled: false, filePath };
    } catch (err: any) {
      return { canceled: true, error: err?.message || 'Erro ao salvar projeto' };
    }
  }

  ipcMain.handle('file:saveProject', async (_event, { content, currentPath, defaultName }: {
    content: string | Uint8Array;
    currentPath?: string | null;
    defaultName?: string;
  }) => saveProject(content, defaultName, currentPath, 'Save CelSketch Project'));

  ipcMain.handle('file:saveProjectAs', async (_event, { content, defaultName }: {
    content: string | Uint8Array;
    defaultName?: string;
  }) => saveProject(content, defaultName, null, 'Save CelSketch Project As'));

  registerRecoveryIpc(recovery, isEditor, closing, toWritableBuffer);
  registerFileImportIpc(editor);
  registerFileExportIpc(editor, sanitizeFilename);
  registerFrameIpc(sanitizeFilename);
}
