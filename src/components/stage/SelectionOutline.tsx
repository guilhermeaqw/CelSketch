import { useMemo, useRef } from 'react';
import type { Point } from '../../types/harmony';
import type { useStageScene } from './useStageScene';
import { editableSelectionVertices } from './selectionVertices';

// Keep the closed selection independent from the painted pixels. The camera
// and live adjustment previews still use the stage's own transforms and clip.
export function separateSelection(scene: ReturnType<typeof useStageScene>, transforming: boolean) {
  return !scene.cameraViewMode && !scene.hsvPreview && !scene.blurPreview &&
    !scene.levelsPreview && !scene.cropMode && !transforming && !scene.isPlaying;
}

interface SelectionOutlineProps {
  scene: ReturnType<typeof useStageScene>;
  polygons: Point[][];
  inverted: boolean;
  // Vertex dots are only offered with a selection tool active and no lasso
  // in progress, so they never steal paint strokes or add/subtract drags.
  editable?: boolean;
  mapPoint?: (clientX: number, clientY: number) => Point;
  onEditing?: (value:boolean) => void;
  onMoveVertex?: (poly: number, index: number, point: Point) => void;
}

export function SelectionOutline({ scene, polygons, inverted, editable, mapPoint, onMoveVertex, onEditing }: SelectionOutlineProps) {
  const { canvasWidth: w, canvasHeight: h, zoom, rotation, flipX, panX, panY } = scene;
  const dragging = useRef<{ poly: number; index: number; pointerId: number } | null>(null);
  const d = useMemo(() => {
    const paths = polygons.filter(poly => poly.length >= 3).map(poly =>
      'M' + poly.map(p => p.x + ' ' + p.y).join('L') + 'Z');
    if (inverted) paths.unshift('M0 0H' + w + 'V' + h + 'H0Z');
    return paths.join('');
  }, [polygons, inverted, w, h]);
  const vertices = useMemo(
    () => editable && mapPoint && onMoveVertex ? editableSelectionVertices(polygons) : [],
    [editable, mapPoint, onMoveVertex, polygons]
  );
  return <svg aria-hidden="true" data-selection-outline="" width="100%" height="100%"
    style={{ position: 'absolute', inset: 0, pointerEvents: 'none',
      filter: scene.grayscaleMode ? 'url(#nexo-rec709-grayscale)' : undefined }}>
    <g style={{ transform: 'translate(50%,50%)' }}>
      <g transform={`translate(${panX} ${panY}) rotate(${rotation}) scale(${flipX ? -zoom : zoom} ${zoom}) translate(${-w/2} ${-h/2})`}
        strokeWidth={1.5 / zoom}>
        <path d={d} fill="#3a86ff" fillOpacity={0.11} fillRule="evenodd" stroke="white" />
        <path d={d} fill="none" stroke="#111" strokeDasharray={6 / zoom + ' ' + 5 / zoom} />
        {vertices.map(({ poly, index, point }) => (
          <g key={poly + ':' + index} data-selection-vertex={poly + ':' + index}>
            <circle cx={point.x} cy={point.y} r={11 / zoom} fill="transparent" stroke="none"
              style={{ pointerEvents: 'all', cursor: 'move', touchAction: 'none' }}
              onPointerDown={event => {
                if (event.button !== 0 || event.shiftKey || event.altKey || event.metaKey || event.ctrlKey) return;
                event.preventDefault();
                event.stopPropagation();
                onEditing?.(true);
                dragging.current = { poly, index, pointerId: event.pointerId };
                event.currentTarget.setPointerCapture(event.pointerId);
              }}
              onPointerMove={event => {
                const drag = dragging.current;
                if (!drag || drag.pointerId !== event.pointerId || !mapPoint || !onMoveVertex) return;
                onMoveVertex(drag.poly, drag.index, mapPoint(event.clientX, event.clientY));
              }}
              onLostPointerCapture={() => { dragging.current = null; onEditing?.(false); }}
              onPointerUp={event => {
                if (dragging.current?.pointerId === event.pointerId) dragging.current = null;
              }}
              onPointerCancel={event => {
                if (dragging.current?.pointerId === event.pointerId) dragging.current = null;
              }} />
            <circle cx={point.x} cy={point.y} r={4.5 / zoom} fill="white" stroke="#111"
              style={{ pointerEvents: 'none' }} />
          </g>
        ))}
      </g>
    </g>
  </svg>;
}
