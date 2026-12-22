import { activityKey, dayKey, readActivity } from '../utils/activity.ts';
import { isWarmup } from './isWarmup.ts';
import type { HarmonyState } from './types';

type Scene = Pick<HarmonyState, 'activeSceneId' | 'layers' | 'projectPath' | 'projectName' | 'openScenes' | 'showWelcome'>;
type Days = Record<string, number>;

function persist(id: string, name: string, days: Days) {
  const data = readActivity();
  let ms = data.projects[id]?.ms || 0;
  for (const [key, elapsed] of Object.entries(days)) {
    data.days[key] = (data.days[key] || 0) + elapsed;
    ms += elapsed;
  }
  data.projects[id] = { name: name || 'Sem título', ms };
  try { localStorage.setItem(activityKey, JSON.stringify(data)); } catch { /* Never interrupt editing. */ }
  return ms;
}

export function createActivityClock(scene: Scene, focused: boolean, start = Date.now()) {
  const idle = 90000;
  let last = start;
  const drafts = new Map<string, Days>();

  let recorded: number | undefined;
  // Read the live interval without flushing, writing storage, or extending idle time.
  function elapsed(now = Date.now()) {
    if (scene.showWelcome || !scene.activeSceneId) return 0;
    const id = isWarmup(scene) ? 'warmup' : scene.projectPath ? 'file:' + scene.projectPath : null;
    const previous = id ? (recorded ??= readActivity().projects[id]?.ms ?? 0)
      : Object.values(drafts.get(scene.activeSceneId) ?? {}).reduce((sum, ms) => sum + ms, 0);
    const live = focused && now - start <= 30000 ? Math.max(0, Math.min(now, last + idle) - start) : 0;
    return previous + live;
  }

  function flush(now = Date.now()) {
    const from = start;
    start = now;
    const end = Math.min(now, last + idle);
    if (!focused || scene.showWelcome || !scene.activeSceneId || end <= from || now - from > 30000) return;

    const warmup = isWarmup(scene);
    const days: Days = warmup || scene.projectPath ? {} : drafts.get(scene.activeSceneId) ?? {};
    const day = new Date(from);
    const midnight = new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1).getTime();
    const key = dayKey(day);
    days[key] = (days[key] || 0) + (Math.min(end, midnight) - from);
    if (end > midnight) {
      const next = dayKey(new Date(end));
      days[next] = (days[next] || 0) + (end - midnight);
    }
    if (warmup) recorded = persist('warmup', 'Aquecimento', days);
    else if (scene.projectPath) recorded = persist('file:' + scene.projectPath, scene.projectName, days);
    else drafts.set(scene.activeSceneId, days);
  }

  function update(next: Scene, now = Date.now()) {
    const changed = scene.activeSceneId !== next.activeSceneId || scene.projectPath !== next.projectPath;
    if (changed || scene.showWelcome !== next.showWelcome) flush(now);
    // A save can finish after switching tabs, and a background tab can close.
    if (drafts.size && (changed || scene.openScenes !== next.openScenes)) {
      for (const [id, days] of drafts) {
        const tab = next.openScenes.find(item => item.id === id);
        if (!tab) {
          drafts.delete(id);
          continue;
        }
        const active = id === next.activeSceneId;
        const path = active ? next.projectPath : tab.path;
        if (!path) continue;
        persist('file:' + path, active ? next.projectName : tab.name, days);
        drafts.delete(id);
      }
    }
    if (changed) recorded = undefined;
    scene = next;
  }

  function interact(now = Date.now()) {
    if (now - last > idle) flush(now);
    last = now;
  }

  function focus(value: boolean, now = Date.now()) {
    flush(now);
    focused = value;
    if (focused) last = now;
  }

  return { flush, update, interact, focus, elapsed };
}
