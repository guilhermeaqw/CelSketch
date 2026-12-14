import type { BrowserWindow, IpcMain, IpcMainInvokeEvent } from 'electron';
import type { RecoveryStore } from './recovery';

type Role = 'editor' | 'launcher' | 'reference';
interface WindowServices {
  window: (role: Role) => BrowserWindow | null;
  entryUrl: string;
  recovery: Pick<RecoveryStore, 'run' | 'discardSession'>;
  setDirty: (dirty: boolean) => void;
  closing: () => boolean;
  closeEditor: (win: BrowserWindow) => void;
  openReference: () => void;
}

export function registerWindowIpc(ipc: Pick<IpcMain, 'handle'>, services: WindowServices) {
  let board: string | null = null;
  const live = (role: Role) => {
    const win = services.window(role);
    return win && !win.isDestroyed() ? win : null;
  };

  // Identity grants the role. The URL only verifies the document loaded in it.
  function sender(event: IpcMainInvokeEvent, roles: readonly Role[]) {
    const role = roles.find(key => live(key)?.webContents === event.sender);
    if (!role || event.sender.isDestroyed()) return null;
    const frame = event.senderFrame;
    if (!frame || frame !== event.sender.mainFrame) return null;
    try {
      const url = new URL(frame.url);
      if (url.searchParams.get('mode') !== (role === 'editor' ? null : role)) return null;
      url.hash = '';
      url.search = '';
      return url.href === services.entryUrl ? live(role) : null;
    } catch {
      return null;
    }
  }

  const all = ['editor', 'launcher', 'reference'] as const;
  const boards = ['editor', 'reference'] as const;
  ipc.handle('window:minimize', event => sender(event, all)?.minimize());
  ipc.handle('window:close', event => sender(event, all)?.close());
  ipc.handle('window:isMaximized', event => sender(event, all)?.isMaximized() ?? false);
  ipc.handle('window:maximize', event => {
    const win = sender(event, all);
    if (!win?.isMaximizable()) return false;
    if (win.isMaximized()) win.unmaximize();
    else win.maximize();
    return win.isMaximized();
  });
  ipc.handle('window:setDirty', (event, dirty: unknown) => {
    if (typeof dirty === 'boolean' && sender(event, ['editor'])) services.setDirty(dirty);
  });
  ipc.handle('window:confirmClose', async (event, discard: unknown) => {
    const win = sender(event, ['editor']);
    if (!win || services.closing() || (discard !== undefined && typeof discard !== 'boolean')) return;
    const current = () => !services.closing() && sender(event, ['editor']) === win;
    await services.recovery.run(async () => {
      if (!current()) return;
      if (discard === true) await services.recovery.discardSession();
      if (current()) services.closeEditor(win);
    });
  });

  ipc.handle('ref:openPopout', event => {
    if (!sender(event, ['editor'])) return { ok: false };
    services.openReference();
    return { ok: true };
  });
  ipc.handle('ref:closePopout', event => {
    if (!sender(event, boards)) return { ok: false };
    live('reference')?.close();
    return { ok: true };
  });
  ipc.handle('ref:setAlwaysOnTop', (event, flag: unknown) => {
    if (!sender(event, boards) || typeof flag !== 'boolean') return { ok: false };
    live('reference')?.setAlwaysOnTop(flag);
    return { ok: true };
  });
  ipc.handle('ref:setWindowOpacity', (event, alpha: unknown) => {
    if (!sender(event, boards) || typeof alpha !== 'number' || !Number.isFinite(alpha)) return { ok: false };
    live('reference')?.setOpacity(Math.max(0.2, Math.min(1, alpha)));
    return { ok: true };
  });
  ipc.handle('ref:pickColor', (event, hex: unknown) => {
    if (!sender(event, ['reference']) || typeof hex !== 'string' || !/^#[\da-f]{6}$/i.test(hex)) return { ok: false };
    live('editor')?.webContents.send('ref:colorPicked', hex);
    return { ok: true };
  });
  ipc.handle('ref:setBoardState', (event, json: unknown) => {
    const win = sender(event, boards);
    if (!win || typeof json !== 'string') return { ok: false };
    try {
      const value = JSON.parse(json);
      if (!Array.isArray(value?.items) || (value.groups !== undefined && !Array.isArray(value.groups)) ||
          (value.grayscale !== undefined && typeof value.grayscale !== 'boolean')) return { ok: false };
    } catch {
      return { ok: false };
    }
    board = json;
    live(win === live('editor') ? 'reference' : 'editor')?.webContents.send('ref:boardUpdated', json);
    return { ok: true };
  });
  ipc.handle('ref:getBoardState', event => sender(event, boards) ? board : null);
}
