import type { BrowserWindow, Display, Rectangle } from 'electron';
import * as fs from 'node:fs';

type EditorState = Rectangle & { monitor: number; maximized: boolean; fullscreen: boolean };

export function editorPlacement(file: string, displays: Display[], fallback: Display) {
  let saved: EditorState | undefined;
  try {
    const p = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (Number.isSafeInteger(p.monitor) && p.width > 0 && p.height > 0 &&
        [p.x,p.y,p.width,p.height].every(n => Number.isSafeInteger(n) && Math.abs(n) < 100000)) {
      saved = p;
    }
  } catch { /* No usable editor preferences yet. */ }
  const display = displays.find(d => d.id === saved?.monitor);
  const area = (display ?? fallback).workArea;
  const defaultWidth = Math.min(1440, Math.round(area.width * .85));
  const defaultHeight = Math.min(900, Math.round(area.height * .85));
  const width = Math.min(area.width, Math.max(1024, saved?.width ?? defaultWidth));
  const height = Math.min(area.height, Math.max(680, saved?.height ?? defaultHeight));
  const x = saved && display ? Math.max(area.x, Math.min(saved.x, area.x + area.width - width))
    : area.x + Math.floor((area.width - width) / 2);
  const y = saved && display ? Math.max(area.y, Math.min(saved.y, area.y + area.height - height))
    : area.y + Math.floor((area.height - height) / 2);
  return {
    bounds: { x, y, width, height },
    maximized: saved?.maximized === true,
    fullscreen: saved?.fullscreen === true
  };
}

export function rememberEditor(win: BrowserWindow, file: string, initial: ReturnType<typeof editorPlacement>,
  monitorFor: (bounds: Rectangle) => number) {
  let maximized = initial.maximized;
  win.on('maximize', () => { maximized = true; });
  win.on('unmaximize', () => {
    if (!win.isMinimized() && !win.isFullScreen()) maximized = false;
  });
  win.on('close', event => {
    // The renderer can cancel the first close while saving scenes and draining captures.
    if (event.defaultPrevented) return;
    const bounds = win.getNormalBounds();
    const fullscreen = win.isFullScreen();
    const state: EditorState = {
      ...bounds, monitor: monitorFor(bounds), fullscreen,
      maximized: win.isMinimized() || fullscreen ? maximized : win.isMaximized()
    };
    try {
      fs.writeFileSync(file + '.tmp', JSON.stringify(state));
      fs.renameSync(file + '.tmp', file);
    } catch (error) { console.warn('Editor placement unavailable', error); }
  });
}
