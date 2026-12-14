import { promises as fs } from 'fs';
import * as path from 'path';
import { randomUUID } from 'crypto';

const pattern = /^([a-f0-9-]{36})_([A-Za-z0-9_-]{0,128})$/;
const missing = (err: unknown) => (err as NodeJS.ErrnoException).code === 'ENOENT';

export class RecoveryStore {
  private readonly directory: string;
  private readonly current = new Map<string, string>();
  private offered?: string;
  private pending = Promise.resolve();

  private readonly root: string;

  constructor(root: string) {
    this.root = root;
    this.directory = path.join(root, 'recovery');
  }

  // Keep publication, reads and deletion ordered even when IPC calls overlap.
  run<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.pending.then(operation);
    this.pending = result.then(() => {}, () => {});
    return result;
  }

  private file(id: string) {
    if (id === 'legacy') return path.join(this.root, 'autosave_recovery.celsketch');
    if (typeof id !== 'string' || !pattern.test(id)) throw new Error('Invalid recovery ID');
    return path.join(this.directory, id + '.celsketch');
  }

  async save(data: string | Buffer, currentPath?: string | null, sceneId?: string, name?: string) {
    if (!data.length) throw new Error('Empty backup');
    const key = sceneId ? 'scene:' + sceneId : currentPath ? 'path:' + path.resolve(currentPath) : 'untitled';
    const label = name || (currentPath ? path.basename(currentPath) : 'Untitled');
    const encoded = Buffer.from(Array.from(label).slice(0, 24).join('')).toString('base64url');
    const id = randomUUID() + '_' + encoded;
    const filePath = this.file(id);
    await fs.mkdir(this.directory, { recursive: true });
    const temp = filePath + '.tmp';
    try {
      await fs.writeFile(temp, data, { flag: 'wx' });
      await fs.rename(temp, filePath);
    } catch (err) {
      await fs.unlink(temp).catch(() => {});
      throw err;
    }
    // Never replace an unresolved backup from a previous session.
    const previous = this.current.get(key);
    this.current.set(key, id);
    if (previous) await this.clear(previous).catch(console.warn);
    return { ok: true, recoveryId: id, filePath, savedToProject: false };
  }

  async list() {
    const names = await fs.readdir(this.directory).catch(err => {
      if (missing(err)) return [];
      throw err;
    });
    const ids = names.filter(n => n.endsWith('.celsketch')).map(n => n.slice(0, -10)).filter(id => pattern.test(id));
    const entries = [];
    for (const recoveryId of [...ids, 'legacy']) {
      const filePath = this.file(recoveryId);
      try {
        const stat = await fs.lstat(filePath);
        if (!stat.isFile()) continue;
        const legacy = recoveryId === 'legacy';
        const name = legacy ? 'Legacy' : Buffer.from(recoveryId.slice(37), 'base64url').toString();
        entries.push({ recoveryId, name, legacy, filePath, mtimeMs: stat.mtimeMs });
      } catch (err) {
        if (!missing(err)) throw err;
      }
    }
    return entries.sort((a, b) => b.mtimeMs - a.mtimeMs || a.recoveryId.localeCompare(b.recoveryId));
  }

  async read(id?: string) {
    const entries = await this.list();
    const entry = id === undefined ? entries[0] : entries.find(item => item.recoveryId === id);
    if (!entry) return { exists: false };
    const data = await fs.readFile(entry.filePath);
    if (id === undefined) this.offered = entry.recoveryId;
    const payload = data.length >= 4 && data.readUInt32BE(0) === 0x504b0304
      ? { bytes: new Uint8Array(data) } : { content: data.toString('utf8') };
    return { exists: true, ...entry, ...payload };
  }

  async clear(id = this.offered) {
    if (id === undefined) return { ok: false };
    try {
      await fs.unlink(this.file(id));
    } catch (err) {
      if (!missing(err)) throw err;
    }
    if (this.offered === id) this.offered = undefined;
    for (const [key, value] of this.current) {
      if (value === id) this.current.delete(key);
    }
    return { ok: true };
  }

  async endSession() {
    this.current.clear();
    this.offered = undefined;
  }

  async discardSession() {
    for (const id of [...this.current.values()]) await this.clear(id);
  }
}
