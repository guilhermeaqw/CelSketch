import type { BrowserWindow, Display, Rectangle } from 'electron';
import { createHash } from 'node:crypto';
import * as fs from 'node:fs';

type Placement = Rectangle & { monitor: number; maximized: boolean };
const valid = (p: Placement) => p && Number.isSafeInteger(p.monitor) &&
  [p.x,p.y,p.width,p.height].every(n => Number.isSafeInteger(n) && Math.abs(n) < 100000) &&
  p.width > 0 && p.height > 0;

export function referenceBounds(saved: Placement | undefined, displays: Display[], fallback: Display, center = false) {
  const p = saved && valid(saved) ? saved : undefined;
  const display = center ? undefined : displays.find(d => d.id === p?.monitor);
  const a = (display ?? fallback).workArea;
  const width = Math.min(a.width, Math.max(300, p?.width ?? 560));
  const height = Math.min(a.height, Math.max(240, p?.height ?? 640));
  const reachable = display && p && p.y >= a.y && p.y + 30 <= a.y + a.height &&
    Math.min(p.x + width, a.x + a.width) - Math.max(p.x, a.x) >= 80;
  return {
    x: reachable ? Math.max(a.x, Math.min(p.x, a.x + a.width - width)) : a.x + Math.floor((a.width-width)/2),
    y: reachable ? Math.min(p.y, a.y + a.height - height) : a.y + Math.floor((a.height-height)/2),
    width, height
  };
}

export function referencePlacements(file: string) {
  const saved = new Map<string, Placement>();
  try {
    const entries = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (Array.isArray(entries)) for (const pair of entries.slice(-200)) {
      if (Array.isArray(pair) && typeof pair[0] === 'string' && valid(pair[1])) saved.set(pair[0], pair[1]);
    }
  } catch { /* First launch or unreadable preferences. */ }
  let scene = '', key = '';
  function remember(win: BrowserWindow, monitor: number) {
    if (!key) return;
    saved.delete(key);
    saved.set(key, { ...win.getNormalBounds(), monitor, maximized: win.isMaximized() });
    if (saved.size > 200) saved.delete(saved.keys().next().value!);
    if (!key.startsWith('tab:')) persist();
  }
  function persist() {
    try {
      fs.writeFileSync(file + '.tmp', JSON.stringify([...saved].filter(([id]) => !id.startsWith('tab:'))));
      fs.renameSync(file + '.tmp', file);
    } catch (error) { console.warn('Reference placement unavailable', error); }
  }
  return {
    remember,
    current: () => saved.get(key),
    select(id: string, path: string | null, capture: () => void) {
      const next = path ? createHash('sha256').update(process.platform === 'win32' ? path.toLowerCase() : path).digest('hex') : 'tab:' + id;
      if (scene === id && key === next) return false;
      capture();
      const changed = scene !== id;
      if (!changed && saved.has(key)) {
        saved.set(next, saved.get(key)!);
        if (path) persist();
      }
      scene = id;
      key = next;
      return changed;
    }
  };
}
