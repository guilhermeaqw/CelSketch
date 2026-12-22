import type { BrowserWindow, IpcMain, IpcMainInvokeEvent } from 'electron';
import type { RecoveryStore } from './recovery';
import { lookup } from 'node:dns/promises';
import { BlockList, isIPv4 } from 'node:net';
import { get as getHttp } from 'node:http';
import { get as getHttps } from 'node:https';

const blocked = new BlockList();
for (const [ip, bits] of [
  ['0.0.0.0',8], ['10.0.0.0',8], ['100.64.0.0',10], ['127.0.0.0',8],
  ['169.254.0.0',16], ['172.16.0.0',12], ['192.0.0.0',24], ['192.0.2.0',24],
  ['192.88.99.0',24], ['192.168.0.0',16], ['198.18.0.0',15], ['198.51.100.0',24],
  ['203.0.113.0',24], ['224.0.0.0',3]
] as const) blocked.addSubnet(ip, bits);

async function referenceImage(url: URL, signal: AbortSignal): Promise<string | null> {
  for (let hop = 0; hop <= 3; hop++) {
    if (!['https:', 'http:'].includes(url.protocol) || url.port || url.username || url.password ||
        url.hostname.includes(':') || /(^|\.)(localhost|local|internal)\.?$/i.test(url.hostname)) return null;
    const { address } = await lookup(url.hostname, { family: 4 });
    if (!isIPv4(address) || blocked.check(address) || signal.aborted) return null;
    // Connect only to the checked address. Retain the URL hostname for TLS and Host.
    const get = url.protocol === 'https:' ? getHttps : getHttp;
    const response = await new Promise<import('node:http').IncomingMessage>((resolve, reject) => {
      get(url, {
        agent: false, family: 4, signal, lookup: (_host, _opts, done) => done(null, address, 4),
        headers: { Accept: 'image/png,image/jpeg,image/webp,image/gif,image/avif' }
      }, resolve).on('error', reject);
    });
    try {
      const { statusCode, headers } = response;
      if (headers.location && [301,302,303,307,308].includes(statusCode ?? 0)) {
        url = new URL(headers.location, url);
        continue;
      }
      const type = headers['content-type']?.split(';')[0].trim().toLowerCase();
      const limit = 12 * 1024 * 1024;
      if (statusCode !== 200 || !type || !/^image\/(png|jpeg|gif|webp|avif)$/.test(type) ||
          Number(headers['content-length']) > limit) return null;
      const chunks: Buffer[] = [];
      let size = 0;
      for await (const chunk of response) {
        size += chunk.length;
        if (size > limit) return null;
        chunks.push(chunk);
      }
      return size ? 'data:' + type + ';base64,' + Buffer.concat(chunks).toString('base64') : null;
    } finally {
      response.destroy();
    }
  }
  return null;
}

type Role = 'editor' | 'launcher' | 'reference';
interface WindowServices {
  transferReference:(win:BrowserWindow)=>void;
  recentBoards: typeof import('./recentReferenceProjects');
  window: (role: Role) => BrowserWindow | null;
  entryUrl: string;
  recovery: Pick<RecoveryStore, 'run' | 'discardSession'>;
  setDirty: (dirty: boolean) => void;
  closing: () => boolean;
  closeEditor: (win: BrowserWindow, resumeProject?: unknown) => void;
  openReference: () => void;
  selectReferenceProject: (id: string, file: string | null) => void;
}

export function registerWindowIpc(ipc: Pick<IpcMain, 'handle'>, services: WindowServices) {
  let board: string | null = null;
  let boardFile: string | null = null;
  let boardScene: string | undefined;
  const knownScenes = new Set<string>();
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
  ipc.handle('ref:listRecentProjects', (event,after?:unknown) =>
    sender(event, boards) ? services.recentBoards.listRecentProjects(event.sender, boardFile,after) : []);
  ipc.handle('ref:loadRecentProject', (event, id: unknown) =>
    sender(event, boards) ? services.recentBoards.loadRecentProject(event.sender, id) : null);

  let downloads = 0;
  ipc.handle('ref:importImage', async (event, raw: unknown) => {
    if (!sender(event, all) || typeof raw !== 'string' || raw.length > 16384 || downloads >= 3) return null;
    downloads++;
    try {
      return await referenceImage(new URL(raw), AbortSignal.timeout(12000));
    } catch {
      return null;
    } finally {
      downloads--;
    }
  });
  ipc.handle('ref:move', (event, x: unknown, y: unknown, end?:unknown) => {
    const win = sender(event, ['reference']);
    if (!win || typeof x !== 'number' || typeof y !== 'number' ||
        !Number.isFinite(x) || !Number.isFinite(y) || Math.abs(x) > 100000 || Math.abs(y) > 100000) return;
    if(win.isMaximized() || win.isFullScreen()){
      if(end===true)services.transferReference(win);
      return;
    }
    win.setPosition(Math.round(x), Math.round(y), false);
  });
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
  ipc.handle('window:confirmClose', async (event, discard: unknown, resumeProject?: unknown) => {
    const win = sender(event, ['editor']);
    if (!win || services.closing() || (discard !== undefined && typeof discard !== 'boolean')) return;
    const current = () => !services.closing() && sender(event, ['editor']) === win;
    await services.recovery.run(async () => {
      if (!current()) return;
      if (discard === true) await services.recovery.discardSession();
      if (current()) services.closeEditor(win, discard === false ? resumeProject : undefined);
    });
  });

  ipc.handle('ref:togglePopout', event => {
    if (!sender(event, boards)) return { ok: false };
    const win = live('reference');
    if (!win) services.openReference();
    else if (win.isMinimized()) { win.restore(); win.focus(); }
    else win.close();
    return { ok: true };
  });
  ipc.handle('ref:openPopout', event => {
    if (!sender(event, boards)) return { ok: false };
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
  ipc.handle('ref:setBoardState', (event, json: unknown, scene?: unknown, file?: unknown) => {
    const win = sender(event, boards);
    if (!win || typeof json !== 'string') return { ok: false };
    try {
      const value = JSON.parse(json);
      if (!Array.isArray(value?.items) || (value.groups !== undefined && !Array.isArray(value.groups)) ||
          (value.grayscale !== undefined && typeof value.grayscale !== 'boolean')) return { ok: false };
    } catch {
      return { ok: false };
    }
    const editor = win === live('editor');
    if (scene !== undefined && (typeof scene !== 'string' || !scene || scene.length > 512)) return { ok: false };
    if (editor && typeof scene === 'string' && file !== undefined) {
      if (!(file === null || (typeof file === 'string' && file.length <= 32768))) return { ok: false };
      services.selectReferenceProject(scene, file);
      boardFile = file;
      boardScene = scene;
      knownScenes.add(scene);
    } else if (file !== undefined || (editor && scene !== undefined && scene !== boardScene) ||
        (!editor && (scene === undefined ? boardScene !== undefined : !knownScenes.has(scene)))) {
      return { ok: false };
    }
    const origin = typeof scene === 'string' ? scene : boardScene;
    // Late writes belong to the old tab and must never replace the active snapshot.
    if (origin === boardScene) board = json;
    const target = live(editor ? 'reference' : 'editor');
    if (!editor && (!target || target.webContents.isDestroyed?.())) return { ok: false };
    if (origin) target?.webContents.send('ref:boardUpdated', json, origin);
    else target?.webContents.send('ref:boardUpdated', json);
    return { ok: true };
  });
  ipc.handle('ref:getBoardState', event => sender(event, boards)
    ? boardScene && board ? { json: board, scene: boardScene } : board
    : null);
}
