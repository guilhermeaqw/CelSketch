import { ipcMain } from 'electron';
import { promises as fsp } from 'fs';
import * as path from 'path';
import { nextRecordingStep } from './recordingSteps';

export function registerFrameIpc(sanitizeFilename: (name: string, fallback: string) => string) {
  // Inspect existing Auto-Rec folder so step_XXXX.jpg continues instead of overwriting step_0001.jpg
  ipcMain.handle('file:getNextStepNumber', async (_event, { dirPath, subFolder }: { dirPath: string; subFolder: string }) => {
    return nextRecordingStep(dirPath, sanitizeFilename(subFolder, 'Scene'));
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
      // Slice off the matched prefix instead of replace(), which copies the
      // whole base64 frame; unmatched input decodes exactly as before.
      const prefix = /^data:image\/[a-zA-Z0-9.+-]+;base64,/.exec(dataUrl);
      const base64Data = prefix ? dataUrl.slice(prefix[0].length) : dataUrl;
      // REC indices can become stale between listing and writing. PNG exports may replace files.
      const recording = /^step_\d+\.jpe?g$/i.test(path.basename(fullPath));
      await fsp.writeFile(fullPath, Buffer.from(base64Data, 'base64'), { flag: recording ? 'wx' : 'w' });
      return { ok: true, fullPath };
    } catch (err: any) {
      return { ok: false, error: err?.message || 'Erro ao gravar frame' };
    }
  });
}
