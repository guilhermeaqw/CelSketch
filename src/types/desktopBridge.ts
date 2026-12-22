import type { LibraryAction } from '../../electron/libraryAction';

export type InstallMode = 'installed' | 'portable' | 'unpacked' | 'dev';

export interface UpdateCheckResult {
  approvedByEditor?: boolean;
  reviewUpdate?: boolean;
  currentVersion: string;
  latestVersion: string;
  updateAvailable: boolean;
  installMode: InstallMode;
  releaseName: string;
  releaseNotes: string;
  publishedAt: string;
  htmlUrl: string;
  assetName: string | null;
  assetUrl: string | null;
  assetSize: number;
  assetSha256: string | null;
  error?: string;
}

export interface UpdateDownloadProgress {
  percent: number;
  downloadedBytes: number;
  totalBytes: number;
  speedBytesPerSec: number;
  stage: 'downloading' | 'verifying';
}

export interface RecoveryEntry {
  recoveryId: string;
  name: string;
  legacy: boolean;
  filePath: string;
  mtimeMs: number;
}

declare global {
  interface Window {
    harmonyAPI?: {
      logDiagnostic?: (event:'step'|'path'|'view'|'begin'|'stroke'|'progress'|'navigator'|'save'|'sample'|'frame'|'fault',values:number[])=>void;
      logStroke?: (phase:string,values:number[],tool?:string,input?:string)=>void;
      logEvent?: (name:string,ms:number)=>void;
      openLogs?: () => Promise<boolean>;
      monitorSample?: () => Promise<{availableRam?:number; totalRam?:number; cpu:number; ram:number|null; gpu:number|null; accelerated:boolean}>;
      minimize: () => Promise<void>;
      maximize: () => Promise<boolean>;
      close: () => Promise<void>;
      isMaximized: () => Promise<boolean>;
      setDirty: (dirty: boolean) => Promise<void>;
      confirmClose?: (discardRecovery?: boolean, resumeProject?: string) => Promise<void>;
      onRequestClose?: (callback: () => void) => () => void;
      getLaunchFile: () => Promise<string | null>;
      onOpenExternalFile: (callback: (filePath: string) => void) => () => void;
      pickSaveTarget: (name: string) => Promise<{
        filePath?: string; format?: 'project' | 'png' | 'jpeg' | 'psd'; error?: string;
      }>;
      saveImageCopy: (filePath: string, dataUrl: string) => Promise<{ ok: boolean; error?: string }>;
      saveBinaryCopy: (filePath: string, bytes: Uint8Array) => Promise<{ ok: boolean; error?: string }>;
      createBatch?:(files:{name:string;bytes:Uint8Array}[])=>Promise<{paths:string[];error:string}|null>;
      saveProject: (
        content: string | Uint8Array,
        currentPath?: string | null,
        defaultName?: string
      ) => Promise<{ canceled: boolean; filePath?: string; error?: string }>;
      saveProjectAs: (
        content: string | Uint8Array,
        defaultName?: string
      ) => Promise<{ canceled: boolean; filePath?: string; error?: string }>;
      autoSave: (
        content: string | Uint8Array,
        currentPath?: string | null,
        sceneId?: string,
        name?: string
      ) => Promise<{ ok: boolean; recoveryId?: string; filePath?: string; savedToProject?: boolean; error?: string }>;
      listRecoveries: () => Promise<RecoveryEntry[]>;
      checkRecovery: (id?: string) => Promise<Partial<RecoveryEntry> & {
        exists: boolean;
        content?: string;
        bytes?: Uint8Array;
      }>;
      clearRecovery: (id?: string) => Promise<{ ok: boolean; error?: string }>;
      openProject: () => Promise<{
        canceled: boolean;
        filePath?: string;
        content?: string;
        bytes?: Uint8Array;
        error?: string;
      }>;
      projectDates: (filePath: string) => Promise<{ created: number | null; modified: number } | null>;
      openProjectByPath: (
        filePath: string
      ) => Promise<{
        canceled: boolean;
        filePath?: string;
        content?: string;
        bytes?: Uint8Array;
        error?: string;
      }>;
      importExternal: () => Promise<{ canceled: boolean; filePath?: string; ext?: string; bytes?: Uint8Array; error?: string }>;
      importAudio: () => Promise<{ canceled: boolean; filePath?: string; name?: string; bytes?: Uint8Array; error?: string }>;
      readAudioByPath: (filePath: string) => Promise<{ canceled: boolean; filePath?: string; name?: string; bytes?: Uint8Array; error?: string }>;
      exportPng: (dataUrl: string, defaultName: string) => Promise<{ canceled: boolean; filePath?: string; error?: string }>;
      pickDirectory: (title?: string) => Promise<{ canceled: boolean; dirPath?: string; error?: string }>;
      getNextStepNumber: (dirPath: string, subFolder: string) => Promise<number>;
      writeFrameToDir: (dirPath: string, name: string, dataUrl: string) => Promise<{ ok: boolean; error?: string }>;
      saveBinaryFile: (
        defaultName: string,
        filterName: string,
        extensions: string[],
        bytes: Uint8Array
      ) => Promise<{ canceled: boolean; filePath?: string; error?: string }>;
      openPath: (targetPath: string) => Promise<void>;
      openExternal: (url: string) => Promise<void>;
      listFonts: () => Promise<string[]>;
      getAppInfo?: () => Promise<{ version: string; installMode: InstallMode; platform: string; editorOpen: boolean }>;
      getLauncherPrefs?: () => Promise<{ autoUpdate?: boolean; autoLaunchIfUpToDate: boolean }>;
      setLauncherPrefs?: (prefs: { autoUpdate?: boolean; autoLaunchIfUpToDate?: boolean }) => Promise<{ autoUpdate?: boolean; autoLaunchIfUpToDate: boolean }>;
      takeLibraryAction?: () => Promise<LibraryAction|null>;
      onLibraryAction?: (callback: (action:LibraryAction)=>void)=>()=>void;
      launchEditor?: (opts?: { projectPath?: string | null; action?: LibraryAction; reviewUpdate?: boolean }) => Promise<{ ok: boolean }>;
      openLauncher?: (approvedVersion?:string) => Promise<{ ok: boolean }>;
      pickProjectFile?: () => Promise<{ canceled: boolean; filePath?: string; error?: string }>;
      checkForUpdates?: () => Promise<UpdateCheckResult>;
      getLastUpdateCheck?: () => Promise<UpdateCheckResult | null>;
      downloadUpdate?: (
        assetUrl: string,
        assetName: string,
        expectedSha256: string | null
      ) => Promise<{ ok: boolean; canceled?: boolean; filePath?: string; sha256Verified?: boolean; error?: string }>;
      cancelDownload?: () => Promise<{ ok: boolean }>;
      installUpdate?: (
        filePath: string,
        installMode: InstallMode,
        automatic?: boolean
      ) => Promise<{ ok: boolean; needsSave?: boolean; error?: string }>;
      onUpdateProgress?: (callback: (progress: UpdateDownloadProgress) => void) => () => void;
      onUpdateStatusChanged?: (callback: (result: UpdateCheckResult) => void) => () => void;
      refTogglePopout?: () => Promise<{ ok: boolean }>;
      refOpenPopout?: () => Promise<{ ok: boolean }>;
      refClosePopout?: () => Promise<{ ok: boolean }>;
      refSetAlwaysOnTop?: (flag: boolean) => Promise<{ ok: boolean }>;
      refSetWindowOpacity?: (alpha: number) => Promise<{ ok: boolean }>;
      refListRecentProjects?: (after?:string) => Promise<Array<{ id: string; name: string; count: number; cover?: string; extras?: string[] }>>;
      refLoadRecentProject?: (id: string) => Promise<import('./harmony').RefBoardData | null>;
      refImportImage?: (url: string) => Promise<string | null>;
      refMove?: (x: number, y: number, end?:boolean) => Promise<void>;
      refPickColor?: (hex: string) => Promise<{ ok: boolean }>;
      refSetBoardState?: (json: string, scene?: string, file?: string | null) => Promise<{ ok: boolean }>;
      refGetBoardState?: () => Promise<string | { json: string; scene: string } | null>;
      onRefColorPicked?: (callback: (hex: string) => void) => () => void;
      onRefBoardUpdated?: (callback: (json: string, scene?: string) => void) => () => void;
      onRefPopoutClosed?: (callback: () => void) => () => void;
    };
  }
}
