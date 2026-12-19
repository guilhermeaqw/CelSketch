import { app, ipcMain, type BrowserWindow } from 'electron';
import { promises as fsp } from 'fs';
import * as path from 'path';
import { resumeFile } from './updateResume';
import { writeFileAtomic } from './atomicFileWriter';
import {
  checkForUpdates,
  downloadUpdate,
  cancelActiveDownload,
  installDownloadedUpdate,
  type UpdateCheckResult,
  type InstallMode
} from './updater';

interface UpdateWindows {
  editor(): BrowserWindow | null;
  launcher(): BrowserWindow | null;
  prepareQuit(): void;
}

export function registerUpdateIpc(windows: UpdateWindows, resumeMarker: string) {
  let lastUpdateCheck: UpdateCheckResult | null = null;
  let approvedUpdate: { version: string; expires: number } | undefined;
  let updateVersion: string | undefined;
  let resume: { version: string; file: string } | undefined;

  // Editor poll, launcher poll and the manual refresh button can all ask at
  // once; share one in-flight network check instead of running duplicates.
  let pendingCheck: Promise<UpdateCheckResult> | null = null;
  ipcMain.handle('updater:check', async (event) => {
    if (!pendingCheck) {
      pendingCheck = checkForUpdates().finally(() => { pendingCheck = null; });
    }
    const res = await pendingCheck;
    lastUpdateCheck = res;
    const mainWindow = windows.editor();
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('updater:statusChanged', res);
    }
    if (event.sender === windows.launcher()?.webContents && approvedUpdate) {
      const approved = approvedUpdate;
      approvedUpdate = undefined;
      if (approved.version === res.latestVersion && approved.expires > Date.now()) {
        return { ...res, approvedByEditor: true };
      }
    }
    return res;
  });

  ipcMain.handle('updater:getLastCheck', () => lastUpdateCheck);

  ipcMain.handle(
    'updater:download',
    async (
      event,
      { assetUrl, assetName, expectedSha256 }: { assetUrl: string; assetName: string; expectedSha256: string | null }
    ) => {
      const sender = event.sender;
      return downloadUpdate(assetUrl, assetName, expectedSha256, (progress) => {
        if (!sender.isDestroyed()) {
          sender.send('updater:progress', progress);
        }
      });
    }
  );

  ipcMain.handle('updater:cancelDownload', () => {
    cancelActiveDownload();
    return { ok: true };
  });

  ipcMain.handle(
    'updater:install',
    async (_event, { filePath, installMode, automatic }: { filePath: string; installMode: InstallMode; automatic?: boolean }) => {
      if (windows.editor()) {
        return { ok: false, needsSave: true, error: 'A atualização será instalada ao fechar o editor.' };
      }

      // Security guard: only execute update files residing strictly inside CelSketch's dedicated temp updates folder
      const updatesRoot = path.resolve(path.join(app.getPath('temp'), 'CelSketch-Updates'));
      const resolvedTarget = path.resolve(String(filePath || ''));
      if (!resolvedTarget.toLowerCase().startsWith((updatesRoot + path.sep).toLowerCase())) {
        return { ok: false, error: 'Caminho de atualização inválido.' };
      }
      if (resume) {
        await writeFileAtomic(resumeMarker, JSON.stringify({...resume, created: Date.now()}));
        if (windows.editor() || !resume) {
          await fsp.rm(resumeMarker, {force:true});
          return {ok:false, needsSave:true, error:'O editor foi reaberto.'};
        }
      }
      let res;
      try {
        res = await installDownloadedUpdate(resolvedTarget, installMode);
      } finally {
        if (!res?.ok) await fsp.rm(resumeMarker, {force:true}).catch(() => {});
      }
      if (res.ok) {
        windows.prepareQuit();
        setTimeout(() => {
          app.quit();
        }, 250);
      }
      return res;
    }
  );

  return {
    editorOpened() {
      resume = undefined;
      updateVersion = undefined;
    },
    editorClosing(file: unknown) {
      resume = updateVersion && resumeFile(file) ? { version: updateVersion, file } : undefined;
      updateVersion = undefined;
    },
    requestReview() {
      const editor = windows.editor();
      if (editor && lastUpdateCheck?.updateAvailable) {
        editor.webContents.send('updater:statusChanged', { ...lastUpdateCheck, reviewUpdate: true });
      }
    },
    approve(version: string) {
      if (!lastUpdateCheck?.updateAvailable || version !== lastUpdateCheck.latestVersion) return;
      updateVersion = version;
      const launcher = windows.launcher();
      if (launcher) launcher.webContents.send('updater:statusChanged', { ...lastUpdateCheck, approvedByEditor: true });
      else approvedUpdate = { version, expires: Date.now() + 60000 };
    }
  };
}
