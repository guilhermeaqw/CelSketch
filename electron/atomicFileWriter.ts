import { randomUUID } from 'node:crypto';
import { promises as fs } from 'node:fs';
import * as path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const writes = new Map<string, Promise<void>>();
const retryable = new Set(['EPERM', 'EBUSY', 'EACCES']);

async function publish(target: string, data: string | Buffer): Promise<void> {
  const dir = path.dirname(target);
  await fs.mkdir(dir, { recursive: true });
  const temp = path.join(dir, `.celsketch-${randomUUID()}.tmp`);
  const handle = await fs.open(temp, 'wx');
  try {
    try {
      await handle.writeFile(data);
      await handle.sync();
    } finally {
      await handle.close();
    }
    // Never fall back to copying over the last good project.
    for (let attempt = 1; ; attempt++) {
      try {
        await fs.rename(temp, target);
        return;
      } catch (error) {
        const code = (error as NodeJS.ErrnoException).code;
        if (attempt >= 5 || !code || !retryable.has(code)) throw error;
        await delay(80 * attempt);
      }
    }
  } catch (error) {
    await fs.unlink(temp).catch(() => {});
    throw error;
  }
}

export async function writeFileAtomic(targetPath: string, data: string | Buffer): Promise<void> {
  const target = path.resolve(targetPath);
  const key = process.platform === 'win32' ? target.toLowerCase() : target;
  const previous = writes.get(key) ?? Promise.resolve();
  const current = previous.catch(() => {}).then(() => publish(target, data));
  writes.set(key, current);
  try {
    await current;
  } finally {
    if (writes.get(key) === current) writes.delete(key);
  }
}
