import { nativeInk } from '../../utils/roundPreview';
import type { SceneInputs } from './sceneInputs';
import type { DrawingLayer, Stroke } from '../../types/harmony';
import type { viewportLayer } from '../canvas/infiniteView';
import { renderStroke } from '../../utils/canvasRenderer';
import { seedResizedInk } from './resizeInk';
import { cachedLayer } from '../../utils/layerHistoryCache';
import { layerCacheCapacity } from '../../utils/bitmapBudget';
import { activeBitmapKey } from './stageFeatures';

type LookupInputs = {
  scene: SceneInputs['scene'];
  surfaces: SceneInputs['surfaces'];
  gesture: SceneInputs['gesture'];
  ordered: DrawingLayer[];
  viewport: DOMMatrix | null;
  canvasWidth: number;
  canvasHeight: number;
  worldWidth: number;
  worldHeight: number;
};

// Capacity-bounded committed-bitmap lookup for one paint: the active cel
// gets checkpoint protection, viewport paints key by their transform.
export function createLayerBitmapLookup({
  scene, surfaces, gesture, ordered, viewport, canvasWidth, canvasHeight, worldWidth, worldHeight
}: LookupInputs) {
const capacity = layerCacheCapacity(canvasWidth, canvasHeight, scene.isEcoMode);
const protectedKey = capacity > 1 && ordered.length > capacity && !gesture.isPanning
  ? activeBitmapKey(scene.layers, scene.activeLayerId, scene.currentFrame, viewport, worldWidth, worldHeight) : undefined;
const getCachedLayerBitmap = (
  key: string,
  strokes: Stroke[],
  tint?: string,
  view?: ReturnType<typeof viewportLayer>
) => {
  if (!view && !tint && key.endsWith(':base')) {
    seedResizedInk(surfaces.layerBitmapCacheRef.current,key,strokes,canvasWidth,canvasHeight,surfaces.imageTick);
  }
  return cachedLayer(
    surfaces.layerBitmapCacheRef.current,
    view ? key + view.key : key,
    strokes,
    canvasWidth,
    canvasHeight,
    surfaces.imageTick,
    capacity,
    !scene.isPlaying &&
      !(viewport && gesture.isPanning) &&
      !tint &&
      key.startsWith(scene.activeLayerId + ':'),
    (target, stroke) =>
      view ? view.paintCommitted(target, stroke, tint) : tint ? renderStroke(target, stroke, tint, 1) : nativeInk(target,stroke,renderStroke),
    protectedKey, view?.offscreenBlocks(strokes,canvasWidth,canvasHeight)
  );
};
  return { capacity, getCachedLayerBitmap };
}
