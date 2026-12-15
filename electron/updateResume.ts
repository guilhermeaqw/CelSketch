import * as fs from 'node:fs';
import * as path from 'node:path';

export const PROJECT_EXTS = new Set(['.celsketch', '.nexo', '.hrm']);

export function resumeFile(value: unknown): value is string {
  return typeof value === 'string' && path.isAbsolute(value) &&
    PROJECT_EXTS.has(path.extname(value).toLowerCase());
}

// One launch only. Never override a file explicitly opened by the user.
export function consumeResume(marker: string, installed: string, explicit: string | null) {
  try {
    const data = fs.readFileSync(marker, 'utf8');
    fs.unlinkSync(marker);
    if (explicit) return explicit;
    const entry = JSON.parse(data);
    const age = Date.now() - entry.created;
    if (entry.version === installed && age >= 0 && age < 24 * 3600000 &&
        resumeFile(entry.file) && fs.statSync(entry.file).isFile()) return entry.file as string;
  } catch { /* No marker, failed installation or moved project. */ }
  return explicit;
}
