import { app } from 'electron';
import { promises as fsp } from 'fs';
import * as path from 'path';
import { writeFileAtomic } from './atomicFileWriter';

export interface LauncherPrefs {
  autoUpdate: boolean;
  autoLaunchIfUpToDate: boolean;
}

function getLauncherPrefsPath(): string {
  return path.join(app.getPath('userData'), 'launcher_prefs.json');
}

export async function readLauncherPrefs(): Promise<LauncherPrefs> {
  try {
    const raw = await fsp.readFile(getLauncherPrefsPath(), 'utf-8');
    const parsed = JSON.parse(raw);
    return {
      autoUpdate: typeof parsed?.autoUpdate === 'boolean' ? parsed.autoUpdate : parsed?.autoLaunchIfUpToDate === true,
      autoLaunchIfUpToDate: Boolean(parsed?.autoLaunchIfUpToDate)
    };
  } catch {
    return { autoUpdate: false, autoLaunchIfUpToDate: false };
  }
}

export async function writeLauncherPrefs(prefs: Partial<LauncherPrefs>): Promise<LauncherPrefs> {
  const current = await readLauncherPrefs();
  const next: LauncherPrefs = {
    autoUpdate: typeof prefs.autoUpdate === 'boolean' ? prefs.autoUpdate : current.autoUpdate,
    autoLaunchIfUpToDate:
      typeof prefs.autoLaunchIfUpToDate === 'boolean' ? prefs.autoLaunchIfUpToDate : current.autoLaunchIfUpToDate
  };
  try {
    await writeFileAtomic(getLauncherPrefsPath(), JSON.stringify(next, null, 2));
  } catch {
    // ignore
  }
  return next;
}
