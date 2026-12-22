import type { LibraryAction } from './libraryAction';
import { contextBridge, ipcRenderer } from 'electron';

// Record only fixed operation identifiers and timings, never arguments or responses.
async function invoke(channel:string,...args:unknown[]) {
  const start=performance.now();
  let failed=false;
  try { return await ipcRenderer.invoke(channel,...args); }
  catch(error){failed=true;throw error;}
  finally {
    if(failed || channel!=='file:writeFrameToDir' && /^(file:|updater:|launcher:|recovery:|export:|ref:open|ref:close)/.test(channel))
      ipcRenderer.send('log:event',failed?'error:'+channel:channel,performance.now()-start);
  }
}
contextBridge.exposeInMainWorld('harmonyAPI', {
  logDiagnostic:(event:string,values:number[])=>{
    try{ipcRenderer.send('log:diagnostic',event,values);}catch{/* Window already closing. */}
  },
  logStroke:(phase:string,values:number[],tool?:string,input?:string)=>ipcRenderer.send('log:stroke',phase,values,tool,input),
  logEvent:(name:string,ms:number)=>ipcRenderer.send('log:event',name,ms),
  openLogs: () => invoke('log:open'),
  monitorSample: () => invoke('monitor:sample'),
  minimize: () => invoke('window:minimize'),
  maximize: () => invoke('window:maximize'),
  close: () => invoke('window:close'),
  isMaximized: () => invoke('window:isMaximized'),
  setDirty: (dirty: boolean) => invoke('window:setDirty', dirty),
  confirmClose: (discardRecovery = true, resumeProject?: string) => invoke('window:confirmClose', discardRecovery, resumeProject),
  onRequestClose: (callback: () => void) => {
    const listener = () => callback();
    ipcRenderer.on('window:requestClose', listener);
    return () => ipcRenderer.removeListener('window:requestClose', listener);
  },
  getLaunchFile: () => invoke('file:getLaunchFile'),
  onOpenExternalFile: (callback: (filePath: string) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, filePath: string) => callback(filePath);
    ipcRenderer.on('file:openExternalPath', listener);
    return () => ipcRenderer.removeListener('file:openExternalPath', listener);
  },
  pickSaveTarget: (name: string) =>
    invoke('file:pickSaveTarget', name),
  saveImageCopy: (filePath: string, dataUrl: string) =>
    invoke('file:saveImageCopy', filePath, dataUrl),
  saveBinaryCopy: (filePath: string, bytes: Uint8Array) =>
    invoke('file:saveBinaryCopy', filePath, bytes),
  createBatch:(files:{name:string;bytes:Uint8Array}[])=>invoke('file:createBatch',files),
  saveProject: (content: string | Uint8Array, currentPath?: string | null, defaultName?: string) =>
    invoke('file:saveProject', { content, currentPath, defaultName }),
  saveProjectAs: (content: string | Uint8Array, defaultName?: string) =>
    invoke('file:saveProjectAs', { content, defaultName }),
  autoSave: (content: string | Uint8Array, currentPath?: string | null, sceneId?: string, name?: string) =>
    invoke('file:autoSave', { content, currentPath, sceneId, name }),
  listRecoveries: () => invoke('file:listRecoveries'),
  checkRecovery: (id?: string) => invoke('file:checkRecovery', id),
  clearRecovery: (id?: string) => invoke('file:clearRecovery', id),
  openProject: () => invoke('file:openProject'),
  projectDates: (filePath: string) => invoke('file:projectDates', filePath),
  openProjectByPath: (filePath: string) => invoke('file:openProjectByPath', { filePath }),
  importExternal: () => invoke('file:importExternal'),
  importAudio: () => invoke('file:importAudio'),
  readAudioByPath: (filePath: string) => invoke('file:readAudioByPath', { filePath }),
  exportPng: (dataUrl: string, defaultName: string) =>
    invoke('file:exportPng', { dataUrl, defaultName }),
  pickDirectory: (title?: string) => invoke('file:pickDirectory', title),
  getNextStepNumber: (dirPath: string, subFolder: string) =>
    invoke('file:getNextStepNumber', { dirPath, subFolder }),
  writeFrameToDir: (dirPath: string, name: string, dataUrl: string) =>
    invoke('file:writeFrameToDir', { dirPath, name, dataUrl }),
  saveBinaryFile: (defaultName: string, filterName: string, extensions: string[], bytes: Uint8Array) =>
    invoke('file:saveBinaryFile', { defaultName, filterName, extensions, bytes }),
  openPath: (targetPath: string) => invoke('shell:openPath', targetPath),
  openExternal: (url: string) => invoke('shell:openExternal', url),
  listFonts: () => invoke('system:listFonts'),

  // Launcher & Auto-Updater APIs
  getAppInfo: () => invoke('app:getInfo'),
  getLauncherPrefs: () => invoke('launcher:getPrefs'),
  setLauncherPrefs: (prefs: { autoUpdate?: boolean; autoLaunchIfUpToDate?: boolean }) => invoke('launcher:setPrefs', prefs),
  takeLibraryAction: () => invoke('launcher:takeAction'),
  onLibraryAction: (callback: (action: LibraryAction)=>void) => {
    const listener = (_event: Electron.IpcRendererEvent, action: LibraryAction) => callback(action);
    ipcRenderer.on('launcher:action',listener);
    return () => ipcRenderer.removeListener('launcher:action',listener);
  },
  launchEditor: (opts?: { projectPath?: string | null; action?: LibraryAction; reviewUpdate?: boolean }) => invoke('launcher:launchEditor', opts),
  openLauncher: (approvedVersion?:string) => invoke('launcher:openLauncher', approvedVersion),
  pickProjectFile: () => invoke('launcher:pickProjectFile'),
  checkForUpdates: () => invoke('updater:check'),
  getLastUpdateCheck: () => invoke('updater:getLastCheck'),
  downloadUpdate: (assetUrl: string, assetName: string, expectedSha256: string | null) =>
    invoke('updater:download', { assetUrl, assetName, expectedSha256 }),
  cancelDownload: () => invoke('updater:cancelDownload'),
  installUpdate: (filePath: string, installMode: string, automatic = false) =>
    invoke('updater:install', { filePath, installMode, automatic }),
  onUpdateProgress: (callback: (progress: any) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, progress: any) => callback(progress);
    ipcRenderer.on('updater:progress', listener);
    return () => ipcRenderer.removeListener('updater:progress', listener);
  },
  onUpdateStatusChanged: (callback: (result: any) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, result: any) => callback(result);
    ipcRenderer.on('updater:statusChanged', listener);
    return () => ipcRenderer.removeListener('updater:statusChanged', listener);
  },

  // Multi-monitor Reference Window APIs
  refTogglePopout: () => invoke('ref:togglePopout'),
  refOpenPopout: () => invoke('ref:openPopout'),
  refListRecentProjects: (after?:string) => invoke('ref:listRecentProjects',after),
  refLoadRecentProject: (id: string) => invoke('ref:loadRecentProject', id),
  refImportImage: (url: string) => invoke('ref:importImage', url),
  refMove: (x: number, y: number, end=false) => invoke('ref:move', x, y, end),
  refClosePopout: () => invoke('ref:closePopout'),
  refSetAlwaysOnTop: (flag: boolean) => invoke('ref:setAlwaysOnTop', flag),
  refSetWindowOpacity: (alpha: number) => invoke('ref:setWindowOpacity', alpha),
  refPickColor: (hex: string) => invoke('ref:pickColor', hex),
  refSetBoardState: (json: string, scene?: string, file?: string | null) =>
    invoke('ref:setBoardState', json, scene, file),
  refGetBoardState: () => invoke('ref:getBoardState'),
  onRefColorPicked: (callback: (hex: string) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, hex: string) => callback(hex);
    ipcRenderer.on('ref:colorPicked', listener);
    return () => ipcRenderer.removeListener('ref:colorPicked', listener);
  },
  onRefBoardUpdated: (callback: (json: string, scene?: string) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, json: string, scene?: string) => callback(json, scene);
    ipcRenderer.on('ref:boardUpdated', listener);
    return () => ipcRenderer.removeListener('ref:boardUpdated', listener);
  },
  onRefPopoutClosed: (callback: () => void) => {
    const listener = () => callback();
    ipcRenderer.on('ref:popoutClosed', listener);
    return () => ipcRenderer.removeListener('ref:popoutClosed', listener);
  }
});
