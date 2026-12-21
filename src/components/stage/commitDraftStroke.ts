import type { Stroke } from '../../types/harmony';
import type { useStageScene } from './useStageScene';
import type { useStageRulers } from './useStageRulers';
import type { useStrokeSession } from './useStrokeSession';
import { finishStrokePoints } from './finishStrokePoints';
import { symmetryCopies } from '../../utils/symmetry';

type StrokeScene = Pick<ReturnType<typeof useStageScene>,
  'canvasWidth' | 'canvasHeight' | 'pushRecentColor' | 'addStroke' |
  'brushSmoothing' | 'usePressure' | 'symmetryMode' | 'symmetrySettings' |
  'addStrokesBatch' | 'captureTimelapseStep'
>;

export function commitDraftStroke(
  activeDraft: Stroke,
  { stabilizerCursorRef, shiftLineAxisRef }: Pick<ReturnType<typeof useStrokeSession>,
    'stabilizerCursorRef' | 'shiftLineAxisRef'>,
  { connecting, lineAnchor }: Pick<ReturnType<typeof useStageRulers>, 'connecting' | 'lineAnchor'>,
  scene: StrokeScene,
  // Paint the final delta into the sealed live buffer before the store
  // commit, so pen-up adoption can take the buffer as the bitmap.
  onFinalize?: (committed: Stroke) => void,
  // The exact symmetry copies about to be appended, so a sealed adoption
  // offer can be extended to cover the whole batch (ids and points
  // identity of the copies only exist here).
  onCopies?: (committed: Stroke, copies: Stroke[]) => void
) {
  const {
    brushSmoothing, usePressure, pushRecentColor, symmetryMode, symmetrySettings,
    canvasWidth, canvasHeight, addStrokesBatch, addStroke, captureTimelapseStep
  } = scene;
  const finalPoints = finishStrokePoints(
    activeDraft, stabilizerCursorRef.current, brushSmoothing, !!shiftLineAxisRef.current, usePressure
  );
  const committed: Stroke = { ...activeDraft, points: activeDraft.points };
  onFinalize?.(committed);
  connecting.current = null;
  lineAnchor.current =
    finalPoints.length && ['brush', 'pencil', 'eraser'].includes(committed.tool)
      ? { id: committed.id, point: finalPoints[finalPoints.length - 1] }
      : null;
  if (committed.tool !== 'eraser') {
    pushRecentColor(committed.color);
  }
  // One undo step for the entire gesture.
  const copies =
    symmetryMode === 'none' ? [] : symmetryCopies(committed, symmetrySettings, canvasWidth, canvasHeight);
  if (copies.length) onCopies?.(committed, copies);
  if (copies.length) {
    addStrokesBatch([committed, ...copies], committed.tool === 'eraser');
  } else {
    addStroke(committed);
  }
  captureTimelapseStep();
}
