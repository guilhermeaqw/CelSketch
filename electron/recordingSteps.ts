import { promises as fs } from 'node:fs';
import * as path from 'node:path';

export async function nextRecordingStep(dirPath: string, scene: string): Promise<number> {
  const base = path.resolve(dirPath);
  const folder = path.resolve(base, scene);
  if (path.dirname(folder) !== base || folder === base) {
    throw new Error('Invalid recording folder');
  }

  let entries: string[];
  try {
    entries = await fs.readdir(folder);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return 1;
    throw error;
  }

  let max = 0;
  for (const entry of entries) {
    const match = /^step_(\d+)\.(?:jpe?g|png)$/i.exec(entry);
    if (match) max = Math.max(max, Number(match[1]));
  }
  if (!Number.isSafeInteger(max + 1)) throw new Error('Recording step limit reached');
  return max + 1;
}
