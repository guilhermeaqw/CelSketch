import type { SceneInputs } from './sceneInputs';

// Keep exports and operations which sample document pixels at native resolution.
// Global post-process no longer forces native resolution: at fractional
// zoom on a large canvas the whole stack (post included, parameters scaled
// to screen pixels) renders at screen size, so slider ticks stay cheap.
// Layer adjustments still render native; their stack samples the document.
export function viewportPreview(input: SceneInputs, snapshot:boolean, adjustments:boolean, matrix:DOMMatrix) {
  const {scene:s,transformState,gesture,selection,bucket,studyView}=input;
  if (snapshot || s.infiniteCanvas || s.cameraViewMode || s.isPlaying || adjustments ||
      s.canvasWidth*s.canvasHeight < 8_000_000 || Math.hypot(matrix.a,matrix.b)>=1 ||
      transformState.transformActive || gesture.liquifySessionRef.current ||
      studyView.study || selection.selectionPolys?.length || bucket.bucketMask ||
      s.hsvPreview || s.levelsPreview || s.blurPreview) return false;
  return !s.layers.some(l=>l.effects?.blur || l.effects?.glow || l.effects?.dropShadow || l.cameraEffects?.length);
}
