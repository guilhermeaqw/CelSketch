import { imageDecoded } from '../../utils/imageCache';
import { lineSutImg, sketchSutImg, sketchPaperImg } from '../../utils/brushSurfaces';
import { independentOfImages, onlyMixesTransparency } from '../../utils/strokeAssets';
import { isDirectStrokeAppend } from '../../store/historyBudget';
import { nativeInk } from '../../utils/roundPreview';
import type { SceneInputs } from './sceneInputs';
import type { DrawingLayer, Stroke } from '../../types/harmony';
import type { viewportLayer } from '../canvas/infiniteView';
import { renderStroke } from '../../utils/canvasRenderer';
import { seedResizedInk } from './resizeInk';
import { cachedLayer } from '../../utils/layerHistoryCache';
import { layerCacheCapacity, paintingCapacity } from '../../utils/bitmapBudget';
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

// An unloaded source can leave placeholder pixels in the stage until the next
// image epoch. Never let the Navigator or a thumbnail retain those pixels.
function decoded(stroke: Stroke) {
  if (stroke.pressureMapping?.stamp) return false;
  if (stroke.tool === 'image' && !stroke.imageDataUrl) return false;
  if (stroke.imageDataUrl && !imageDecoded(stroke.imageDataUrl)) return false;
  if (stroke.preset==='csp_line' && !lineSutImg.naturalWidth) return false;
  if (stroke.preset==='csp_sketch' && !(sketchSutImg.naturalWidth && sketchPaperImg.naturalWidth)) return false;
  return true;
}

// Capacity-bounded committed-bitmap lookup for one paint: the active cel
// gets checkpoint protection, viewport paints key by their transform.
export function createLayerBitmapLookup({
  scene, surfaces, gesture, ordered, viewport, canvasWidth, canvasHeight, worldWidth, worldHeight
}: LookupInputs) {
const complex = !viewport && !scene.isPlaying && ordered.length >= 12 &&
  ordered.some(l=>l.clippingMask) && ordered.some(l=>l.blendMode && l.blendMode!=='source-over');
const capacity = complex
  ? paintingCapacity(canvasWidth,canvasHeight,scene.isEcoMode,surfaces.playback.bytes())
  : layerCacheCapacity(canvasWidth, canvasHeight, scene.isEcoMode);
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
  const cache=surfaces.layerBitmapCacheRef.current;
  const previous=!view && !tint ? cache.get(key) : undefined;
  let painted=0;
  const result=cachedLayer(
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
    (target, stroke) => {
      if (onlyMixesTransparency(strokes)) return;
      painted++;
      return view ? view.paintCommitted(target, stroke, tint) : tint ? renderStroke(target, stroke, tint, 1) : nativeInk(target,stroke,renderStroke);
    },
    protectedKey, view?.offscreenBlocks(strokes,canvasWidth,canvasHeight)
  );
  if (!view && !tint && key.endsWith(':base')) {
    const entry=cache.get(key);
    if (entry && entry!==previous && entry.canvas===result && entry.strokesRef===strokes &&
        !independentOfImages(strokes)) {
      const inherits=previous?.assetsVerified && previous.imgTick===surfaces.imageTick &&
        previous.width===canvasWidth && previous.height===canvasHeight &&
        strokes.length===previous.strokesRef.length+1 && isDirectStrokeAppend(previous.strokesRef,strokes);
      entry.assetsVerified=inherits ? decoded(strokes[strokes.length-1])
        : painted===strokes.length && strokes.every(decoded);
    }
  }
  return result;
};
  return { capacity, getCachedLayerBitmap };
}
