import type { SceneInputs } from './sceneInputs';
import { hasActivePostProcess } from '../../utils/postProcessUtils';

// Keep exports and operations which sample document pixels at native resolution.
export function viewportPreview(input: SceneInputs, snapshot:boolean, adjustments:boolean, matrix:DOMMatrix) {
  const {scene:s,transformState,gesture,selection,bucket,studyView}=input;
  if (snapshot || s.infiniteCanvas || s.cameraViewMode || s.isPlaying || adjustments ||
      s.canvasWidth*s.canvasHeight < 8_000_000 || Math.hypot(matrix.a,matrix.b)>=1 ||
      transformState.transformActive || gesture.liquifySessionRef.current ||
      studyView.study || selection.selectionPolys?.length || bucket.bucketMask ||
      s.hsvPreview || s.levelsPreview || s.blurPreview || hasActivePostProcess(s.postProcess)) return false;
  return !s.layers.some(l=>l.effects?.blur || l.effects?.glow || l.effects?.dropShadow || l.cameraEffects?.length);
}
