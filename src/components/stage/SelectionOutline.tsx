import { useMemo } from 'react';
import type { Point } from '../../types/harmony';
import type { useStageScene } from './useStageScene';

// Keep the closed selection independent from the painted pixels. The camera
// and live adjustment previews still use the stage's own transforms and clip.
export function separateSelection(scene: ReturnType<typeof useStageScene>, transforming: boolean) {
  return !scene.cameraViewMode && !scene.hsvPreview && !scene.blurPreview &&
    !scene.levelsPreview && !scene.cropMode && !transforming && !scene.isPlaying;
}

export function SelectionOutline({ scene, polygons, inverted }: {
  scene: ReturnType<typeof useStageScene>;
  polygons: Point[][];
  inverted: boolean;
}) {
  const { canvasWidth: w, canvasHeight: h, zoom, rotation, flipX, panX, panY } = scene;
  const d = useMemo(() => {
    const paths = polygons.filter(poly => poly.length >= 3).map(poly =>
      'M' + poly.map(p => p.x + ' ' + p.y).join('L') + 'Z');
    if (inverted) paths.unshift('M0 0H' + w + 'V' + h + 'H0Z');
    return paths.join('');
  }, [polygons, inverted, w, h]);
  return <svg aria-hidden="true" data-selection-outline="" width="100%" height="100%"
    style={{ position: 'absolute', inset: 0, pointerEvents: 'none',
      filter: scene.grayscaleMode ? 'url(#nexo-rec709-grayscale)' : undefined }}>
    <g style={{ transform: 'translate(50%,50%)' }}>
      <g transform={`translate(${panX} ${panY}) rotate(${rotation}) scale(${flipX ? -zoom : zoom} ${zoom}) translate(${-w/2} ${-h/2})`}
        strokeWidth={1.5 / zoom}>
        <path d={d} fill="#3a86ff" fillOpacity={0.11} fillRule="evenodd" stroke="white" />
        <path d={d} fill="none" stroke="#111" strokeDasharray={6 / zoom + ' ' + 5 / zoom} />
      </g>
    </g>
  </svg>;
}
