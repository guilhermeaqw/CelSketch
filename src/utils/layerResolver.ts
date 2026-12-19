// Fachada pública do resolver de camadas. As implementações vivem em módulos
// folha (layerState, imageCache, frameIndex) para o export poder importar só
// o que usa sem ciclo; os nomes exportados daqui não mudam.
export { getInterpolatedLayerTransform, getLayerEffectiveOpacity, isLayerEffectivelyVisible } from './layerState.ts';
export { bandAssetsReady, exportImages, getCachedImage, imageCacheStats, pendingCrop, preloadFrameImages, retainSceneImages } from './imageCache.ts';
export { getEffectiveCelSourceFrame, getEffectiveFrameStrokes } from './frameIndex.ts';
