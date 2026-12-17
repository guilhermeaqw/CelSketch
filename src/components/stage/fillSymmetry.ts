import type { Point, Stroke } from '../../types/harmony';
import type { useStageScene } from './useStageScene';
import { symmetryCopies } from '../../utils/symmetry';
import type { performFloodFill } from '../../utils/floodFill';
import type { SmartFillOutcome } from '../../utils/smartFill';
import { useHarmonyStore } from '../../store/useHarmonyStore';

type Geometry = Pick<ReturnType<typeof useStageScene>, 'symmetryMode' | 'symmetrySettings' | 'canvasWidth' | 'canvasHeight'>;
type Mask = NonNullable<ReturnType<typeof performFloodFill>>;

export function fillPaths(points: Point[], scene: Geometry) {
  const { symmetryMode, symmetrySettings, canvasWidth, canvasHeight } = scene;
  if (!symmetryMode || symmetryMode === 'none') return [points];
  const gesture: Stroke = {
    id: '', tool: 'fill', artLayer: 'LA', swatchId: '', color: '', size: 1, opacity: 1, smoothing: 0, points
  };
  const copies = symmetryCopies(gesture, symmetrySettings, canvasWidth, canvasHeight);
  return [points, ...copies.map(copy => copy.points)];
}

// The renderer uses even-odd for extraPolys. Join closed loops with retraced
// segments and preserve winding across reflections so overlaps stay filled.
function lassoPath(points: Point[], scene: Geometry) {
  const paths = fillPaths(points, scene);
  if (paths.length === 1) return points;
  const joined: Point[] = [];
  paths.forEach((path, index) => {
    if (scene.symmetrySettings.mode !== 'radial' && (index === 1 || index === 2)) path.reverse();
    for (const point of path) joined.push(point);
    joined.push(path[0], points[0]);
  });
  return joined;
}

type LassoScene = Geometry & Pick<ReturnType<typeof useStageScene>,
  'activeArtLayer' | 'activeSwatch' | 'activeColor' | 'brushOpacity' | 'bucketBehind' |
  'addStroke' | 'pushRecentColor' | 'captureTimelapseStep'>;

export function commitLassoFill(scene: LassoScene, polygon: Point[], clipPolys?: Point[][], clipInverted = false) {
  if (polygon.length < 3) return;
  const applied = scene.addStroke({
    id: `st-lfill-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    tool: 'fill',
    artLayer: scene.activeArtLayer,
    swatchId: scene.activeSwatch.id,
    color: scene.activeColor,
    size: 1,
    opacity: scene.brushOpacity,
    smoothing: 0,
    points: lassoPath(polygon.map(({ x, y }) => ({ x, y })), scene),
    ...(clipPolys?.length ? { clipPolys, clipInverted } : {}),
    filled: true
  }, scene.bucketBehind);
  if (applied === false) return;
  scene.pushRecentColor(scene.activeColor);
  scene.captureTimelapseStep();
}

// Binary masks share a color. Composite before applying opacity, keeping
// only the accumulated crop and the current copy between iterations.
function union(a: Mask | null, b: Mask): Mask {
  if (!a) return b;
  const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y);
  const w = Math.max(a.x + a.w, b.x + b.w) - x;
  const h = Math.max(a.y + a.h, b.y + b.h) - y;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw Error('Missing fill context');
  for (const mask of [a, b]) {
    ctx.drawImage(mask.canvas, mask.x - x, mask.y - y);
    mask.canvas.width = 0;
  }
  return { canvas, x, y, w, h };
}

export function bucketUnion(paths: Point[][], calculate: (seed: Point) => Mask | null) {
  let result: Mask | null = null;
  const seen = new Set<string>();
  for (const [seed] of paths) {
    const key = Math.round(seed.x) + ',' + Math.round(seed.y);
    if (seen.has(key)) continue;
    seen.add(key);
    const mask = calculate(seed);
    if (mask) result = union(result, mask);
  }
  return result;
}

export async function smartUnion(paths: Point[][], calculate: (path: Point[]) => SmartFillOutcome,
  finish: (result: SmartFillOutcome) => void, cancel: () => void) {
  const { layers, activeLayerId, currentFrame, activeTool, canvasWidth, canvasHeight } = useHarmonyStore.getState();
  function stale() {
    const now = useHarmonyStore.getState();
    return now.layers !== layers || now.activeLayerId !== activeLayerId ||
      now.currentFrame !== currentFrame || now.activeTool !== activeTool ||
      now.canvasWidth !== canvasWidth || now.canvasHeight !== canvasHeight;
  }
  let result: SmartFillOutcome;
  let merged: Mask | null = null;
  try {
    result = calculate(paths[0]);
    for (let i = 0; i < paths.length; i++) {
      const outcome = i ? calculate(paths[i]) : result;
      if (!outcome.fill) continue;
      result = outcome;
      if (paths.length === 1) break;
      const { x, y, w, h, dataUrl } = outcome.fill;
      const image = new Image();
      image.src = dataUrl;
      await image.decode();
      if (stale()) return cancel();
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw Error('Missing fill context');
      ctx.drawImage(image, 0, 0);
      merged = union(merged, { x, y, w, h, canvas });
    }
    if (merged && result.fill) {
      const { canvas, x, y, w, h } = merged;
      const dataUrl = canvas.toDataURL('image/png');
      if (dataUrl === 'data:,') return cancel();
      result = { ...result, fill: { ...result.fill, x, y, w, h, dataUrl } };
    }
  } catch (error) {
    console.warn('Smart fill failed', error);
    return cancel();
  } finally {
    if (merged) merged.canvas.width = 0;
  }
  finish(result);
}
