import { app, screen, type BrowserWindow, type Rectangle } from 'electron';
import * as fs from 'node:fs';
import * as path from 'node:path';

type Placement = Rectangle & { maximized: boolean; fullscreen: boolean };
const file = () => path.join(app.getPath('userData'), 'launcher-window.json');
const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));

export function launcherPlacement(fallback: Electron.Display) {
  let saved: Placement | undefined;
  try {
    const data = JSON.parse(fs.readFileSync(file(), 'utf8'));
    if ([data.x, data.y, data.width, data.height].every(Number.isSafeInteger) &&
        data.width > 0 && data.height > 0 && [data.x, data.y, data.width, data.height].every(v => Math.abs(v) < 100000)) saved = data;
  } catch { /* First launch or unreadable preferences. */ }
  const area = (saved ? screen.getDisplayMatching(saved) : fallback).workArea;
  const scale = Math.min(Math.max(Math.min(area.width / 1920, area.height / 1032),
    700 / 1266, 480 / 779), area.width / 1266, area.height / 779);
  const width = Math.min(area.width, saved ? Math.max(700, saved.width) : Math.round(1266 * scale));
  const height = Math.min(area.height, saved ? Math.max(480, saved.height) : Math.round(779 * scale));
  return {
    maximized: saved?.maximized === true, fullscreen: saved?.fullscreen === true,
    bounds: {
      width, height,
      x: saved ? clamp(saved.x, area.x, area.x + area.width - width) : area.x + Math.floor((area.width - width) / 2),
      y: saved ? clamp(saved.y, area.y, area.y + area.height - height) : area.y + Math.floor((area.height - height) / 2)
    }
  };
}

export function rememberLauncher(win: BrowserWindow, initial: ReturnType<typeof launcherPlacement>) {
  let maximized = initial.maximized;
  win.on('maximize', () => { maximized = true; });
  win.on('unmaximize', () => { if (!win.isMinimized()) maximized = false; });
  win.once('ready-to-show', () => {
    if (initial.maximized) win.maximize();
    if (initial.fullscreen) win.setFullScreen(true);
    win.show();
  });
  win.on('close', () => {
    const state: Placement = {
      ...win.getNormalBounds(), maximized: win.isMinimized() ? maximized : win.isMaximized(),
      fullscreen: win.isFullScreen()
    };
    // Close can end the process immediately. Persist just once, outside resize events.
    try { fs.writeFileSync(file(), JSON.stringify(state)); }
    catch (err) { console.warn('Launcher placement unavailable', err); }
  });
}
