import { ipcMain } from 'electron';
import type { RecoveryStore } from './recovery';
import { writeFileAtomic } from './atomicFileWriter';

export function registerRecoveryIpc(
  recovery: RecoveryStore,
  isEditor: (event: Electron.IpcMainInvokeEvent) => boolean | null,
  closing: () => boolean,
  toWritableBuffer: (content: string | Uint8Array) => string | Buffer
) {
  // Manual saves leave cleanup to the caller with the exact snapshot ID.
  ipcMain.handle('file:autoSave', async (event, { content, currentPath, sceneId, name }: {
    content: string | Uint8Array; currentPath?: string | null; sceneId?: string; name?: string;
  }) => {
    try {
      return await recovery.run(async () => {
        if (!isEditor(event) || closing()) return { ok: false, error: 'Editor unavailable' };
        const data = toWritableBuffer(content);
        if (currentPath?.trim()) {
          await writeFileAtomic(currentPath, data);
          return { ok: true, savedToProject: true, filePath: currentPath };
        }
        return recovery.save(data, currentPath, sceneId, name);
      });
    } catch (err: any) {
      return { ok: false, error: err?.message || 'Auto-save failed' };
    }
  });

  ipcMain.handle('file:listRecoveries', event =>
    isEditor(event) ? recovery.run(() => recovery.list()) : []);
  ipcMain.handle('file:checkRecovery', (event, id?: string) =>
    isEditor(event) ? recovery.run(() => recovery.read(id)) : { exists: false });
  ipcMain.handle('file:clearRecovery', async (event, id?: string) => {
    if (!isEditor(event)) return { ok: false };
    try {
      return await recovery.run(() => recovery.clear(id));
    } catch (err: any) {
      return { ok: false, error: err?.message };
    }
  });
}
