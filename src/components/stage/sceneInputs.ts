import type { TransformHandle } from '../canvas/transformHelpers';
import type { useStudyPreview } from './useStudyPreview';
import type { createLayerPainter } from './createLayerPainter';
export type SceneInputs = Parameters<typeof createLayerPainter>[0] & {
  studyView: Pick<ReturnType<typeof useStudyPreview>, 'editingStudy' | 'study' | 'studyImage'>;
  gesture: { isPanning: boolean };
  transformState: { activeTransformHandle: TransformHandle | null };
};
