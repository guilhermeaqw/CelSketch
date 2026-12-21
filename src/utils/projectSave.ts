import { saveTrace } from './saveTrace';
import { paperColor } from './canvasPaper';
import { exportImages } from './layerResolver';
import { withPngDensity } from './pngDensity';
import { projectData } from '../store/projectData';
import { useHarmonyStore } from '../store/useHarmonyStore';
import { preloadFrameImages, renderFrameToCanvas } from './canvasRenderer';
import { packProjectToZip } from './projectCodec';
import { renderPreviewFrame, buildProjectPreviewFrames, projectPoster, encodePreview, previewCanvas, saveCachedPreview } from './previewCache';

const RECENT_KEY = 'celsketch_recent_projects';
const THUMBS_KEY = 'celsketch_recent_thumbs';

const previews = new Map<string, symbol>();
async function saveProjectThumbnail(filePath: string) {
  const token = Symbol();
  previews.set(filePath,token);
  const isCancelled = () => previews.get(filePath) !== token;
  const finish = () => { if (!isCancelled()) previews.delete(filePath); };
  try {
    const s = useHarmonyStore.getState();
    // Pick the first drawn frame (fallback to frame 1) so thumbnails aren't blank when art starts later!
    let previewFrame = 1;
    let earliest = Infinity;
    for (const l of s.layers) {
      if (l.type === 'folder') continue;
      for (const [k, st] of Object.entries(l.frames || {})) {
        if (st && st.length > 0) earliest = Math.min(earliest, Number(k));
      }
    }
    if (Number.isFinite(earliest)) previewFrame = earliest;
    await preloadFrameImages(s.layers, previewFrame, previewFrame);
    if (isCancelled()) return;
    const src = document.createElement('canvas');
    await renderPreviewFrame(src, s.layers, previewFrame, s.canvasWidth, s.canvasHeight, isCancelled);
    if (isCancelled()) return;
    const thumb = encodePreview(src, previewCanvas(src.width, src.height, 768), 0.90);
    const seed = { frame: previewFrame, poster: projectPoster(src), thumb };
    src.width = src.height = 0;
    const map = JSON.parse(localStorage.getItem(THUMBS_KEY) || '{}');
    map[filePath] = seed.poster;
    // Prune orphaned thumbnails not in the active recent projects list (prevents 5MB localStorage exhaustion!)
    const activeRecents = new Set(loadRecentPaths());
    activeRecents.add(filePath);
    for (const k of Object.keys(map)) {
      if (!activeRecents.has(k)) delete map[k];
    }
    try { localStorage.setItem(THUMBS_KEY, JSON.stringify(map)); } catch { /* IndexedDB stores the full preview below. */ }
    // Also pre-generate & cache animated hover preview frames in IndexedDB on idle so Welcome Screen hover is 0ms instant!
    const snap = {
      layers: s.layers,
      width: s.canvasWidth,
      height: s.canvasHeight,
      fps: s.fps,
      playStart: s.playStart,
      playEnd: s.playEnd
    };
    window.setTimeout(() => {
      if (isCancelled()) return;
      buildProjectPreviewFrames(snap, {isCancelled, seed})
        .then((preview) => {
          if (!isCancelled() && preview && preview.frames.length > 0) {
            return saveCachedPreview(filePath, preview);
          }
        })
        .catch(() => {}).finally(finish);
    }, 120);
  } catch {
    finish();
    // ignore storage quota errors
  }
}

export function loadRecentPaths(): string[] {
  try {
    const raw = localStorage.getItem(RECENT_KEY);
    const paths: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(paths) ? paths.filter((p): p is string => typeof p === "string") : [];
  } catch {
    return [];
  }
}

export function saveRecentPath(filePath: string): string[] {
  const existing = loadRecentPaths().filter((p) => p !== filePath);
  const updated = [filePath, ...existing].slice(0, 12);
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(updated));
  } catch {
    // ignore storage errors
  }
  return updated;
}

type State = ReturnType<typeof useHarmonyStore.getState>;

function capture(state: State) {
  return {
    activeSceneId: state.activeSceneId,
    projectPath: state.projectPath,
    data: projectData(state)
  };
}

export type SaveSnapshot = ReturnType<typeof capture>;

export function matchesSave(snapshot: SaveSnapshot, state: State): boolean {
  if (snapshot.activeSceneId !== state.activeSceneId || snapshot.projectPath !== state.projectPath) return false;
  const current = projectData(state);
  return (Object.keys(current) as (keyof typeof current)[]).every(key => snapshot.data[key] === current[key]);
}

type SaveResult =
  | { status: 'exported'; filePath: string }
  | { status: 'saved'; recentPaths?: string[] }
  | { status: 'auto'; snapshot: SaveSnapshot; savedToProject: boolean }
  | { status: 'canceled' }
  | { status: 'error'; error: string };

type SaveMode = 'save' | 'saveAs' | 'auto' | 'close';
const recoveryIds = new Map<string, string>();
const pending = new Map<string, Promise<SaveResult>>();

export function registerRecovery(scene: string, id: string) {
  recoveryIds.set(scene, id);
}

export async function discardSceneRecovery(scene: string) {
  const id = recoveryIds.get(scene);
  if (id && (await window.harmonyAPI?.clearRecovery(id))?.ok && recoveryIds.get(scene) === id) {
    recoveryIds.delete(scene);
  }
}

export async function saveProject(mode: SaveMode): Promise<SaveResult> {
  const scene = useHarmonyStore.getState().activeSceneId;
  while (pending.has(scene)) {
    if (mode === 'auto') return { status: 'canceled' };
    await pending.get(scene)?.catch(() => {});
    if (useHarmonyStore.getState().activeSceneId !== scene) return { status: 'canceled' };
  }
  const trace = saveTrace(mode==='auto');
  const task = writeScene(mode,trace);
  pending.set(scene, task);
  try {
    const result=await task;
    trace.finish(result);
    return result;
  } catch(error){
    trace.finish();
    throw error;
  } finally {
    pending.delete(scene);
  }
}

async function saveCopy(state: State, filePath: string, format: 'png' | 'jpeg' | 'psd'): Promise<SaveResult> {
  const { layers, currentFrame, canvasWidth, canvasHeight, postProcess } = state;
  const images = exportImages();
  try {
    await images.preload(layers, currentFrame, currentFrame, true, true);
    const dpi = state.openScenes.find(scene => scene.id === state.activeSceneId)?.dpi;
    if (format === 'psd') {
      // Loaded on demand so the PSD encoder stays out of the save path.
      const { exportPsdFrame } = await import('./psdExport');
      const res = await exportPsdFrame(
        layers, currentFrame, canvasWidth, canvasHeight, undefined,
        { bgColor: paperColor(state), postProcess, dpi, destination: filePath }
      );
      return res.error
        ? { status: 'error', error: res.error }
        : { status: 'exported', filePath };
    }
    const canvas = document.createElement('canvas');
    renderFrameToCanvas(canvas, layers, currentFrame, canvasWidth, canvasHeight,
      format === 'png' ? paperColor(state) : '#ffffff', true, postProcess);
    const encoded = await new Promise<string>((resolve, reject) => {
      canvas.toBlob(blob => {
        canvas.width = canvas.height = 0;
        if (!blob) return reject(new Error('Falha ao gerar a imagem.'));
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result as string);
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(blob);
      }, 'image/' + format, 0.95);
    });
    const url = format === 'png' ? withPngDensity(encoded, dpi) : encoded;
    const result = await window.harmonyAPI!.saveImageCopy(filePath, url);
    return result.ok ? { status: 'exported', filePath }
      : { status: 'error', error: result.error || 'Falha ao salvar a cópia.' };
  } catch (err) {
    return { status: 'error', error: String(err) };
  } finally {
    images.release();
  }
}

async function writeScene(mode: SaveMode,trace:ReturnType<typeof saveTrace>): Promise<SaveResult> {
  const api = window.harmonyAPI;
  if (!api) return { status: 'canceled' };
  const state = useHarmonyStore.getState();
  const snapshot = capture(state);
  const { activeSceneId, projectPath } = snapshot;
  const projectName = snapshot.data.name;
  let destination = projectPath;
  if (mode === 'saveAs' || (mode === 'save' && !projectPath)) {
    const target = await api.pickSaveTarget(projectName);
    if (target.error) return { status: 'error', error: target.error };
    if (!target.filePath || !target.format) return { status: 'canceled' };
    // PNG/JPEG/PSD are a copy of the current frame: the project keeps its
    // path, dirty flag and recovery exactly as they were.
    if (target.format !== 'project') return saveCopy(state, target.filePath, target.format);
    destination = target.filePath;
  }
  trace.begin(typeof Worker !== 'undefined');
  const data = typeof Worker !== 'undefined'
    ? await import('./backgroundSave').then(m => m.packInBackground(snapshot.data))
        .catch(() => {trace.fallback();return packProjectToZip(snapshot.data);})
    : await packProjectToZip(snapshot.data);

  trace.ready(data.byteLength);
  let path: string;
  let name = projectName;
  if (mode === 'auto') {
    // Packing may finish after the tab was closed or redirected by Save As.
    const current = useHarmonyStore.getState();
    if (current.activeSceneId !== activeSceneId || current.projectPath !== projectPath ||
        !current.openScenes.some(tab => tab.id === activeSceneId)) return { status: 'canceled' };
    const result = await trace.write(()=>api.autoSave(data, projectPath, activeSceneId, projectName));
    if (!result?.ok || result.error) {
      return { status: 'error', error: result?.error || 'Falha no auto-save.' };
    }
    if (result.recoveryId) {
      const latest = useHarmonyStore.getState();
      if (!latest.openScenes.some(scene => scene.id === activeSceneId)) {
        await api.clearRecovery(result.recoveryId);
      } else {
        await discardSceneRecovery(activeSceneId);
        registerRecovery(activeSceneId, result.recoveryId);
      }
    }
    if (!result.savedToProject || !projectPath) {
      return { status: 'auto', snapshot, savedToProject: !!result.savedToProject };
    }
    path = projectPath;
  } else {
    const result = await trace.write(()=>api.saveProject(data, destination, projectName));
    if (result.error) return { status: 'error', error: result.error };
    if (result.canceled || !result.filePath) return { status: 'canceled' };
    path = result.filePath;
    name = path.split(/[\\/]/).pop()?.replace(/\.(celsketch|nexo|hrm)$/i, '') || projectName;
  }

  const latest = useHarmonyStore.getState();
  const unchanged = matchesSave(snapshot, latest);
  latest.markSceneSaved(activeSceneId, name, path, unchanged);
  if (unchanged) await discardSceneRecovery(activeSceneId).catch(console.warn);
  const recentPaths = mode === 'save' || mode === 'saveAs' ? saveRecentPath(path) : undefined;
  // Autosave runs on a timer while drawing: rendering the thumbnail and the
  // animated preview there costs a full frame render plus encodes. Manual
  // saves and closing refresh them, so the welcome screen stays current.
  if (mode !== 'auto' && useHarmonyStore.getState().activeSceneId === activeSceneId) {
    const thumbnail = saveProjectThumbnail(path);
    if (mode === 'close') await thumbnail;
  }
  return mode === 'auto'
    ? { status: 'auto', snapshot, savedToProject: true }
    : { status: 'saved', recentPaths };
}

export async function saveOpenScenes(): Promise<boolean> {
  // Save EVERY dirty open scene tab (active AND background tabs) before closing!
  const initial = useHarmonyStore.getState();
  const dirtyIds: string[] = [];
  if (initial.isDirty && initial.activeSceneId) dirtyIds.push(initial.activeSceneId);
  for (const sc of initial.openScenes) {
    if (sc.id !== initial.activeSceneId && sc.isDirty) {
      dirtyIds.push(sc.id);
    }
  }

  for (const tabId of dirtyIds) {
    let cur = useHarmonyStore.getState();
    if (cur.activeSceneId !== tabId) {
      cur.switchSceneTab(tabId);
      cur = useHarmonyStore.getState();
    }
    if (cur.activeSceneId !== tabId) return false;
    if (!cur.isDirty) continue;
    const result = await saveProject('close');
    if (result.status === 'error') {
      throw Error('Erro ao salvar "' + cur.projectName + '": ' + result.error);
    }
    if (result.status !== 'saved') return false;
  }

  const latest = useHarmonyStore.getState();
  if (latest.isDirty || latest.openScenes.some(sc => sc.id !== latest.activeSceneId && sc.isDirty)) return false;
  return true;
}
