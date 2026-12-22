import { useStageScene } from './stage/useStageScene';
import { useStageSurfaces } from './stage/useStageSurfaces';
import { useStrokeSession } from './stage/useStrokeSession';
import { useStageFeedback } from './stage/useStageFeedback';
import { useStudyPreview } from './stage/useStudyPreview';
import { useStageSelection } from './stage/useStageSelection';
import { useStageCrop } from './stage/useStageCrop';
import { useStageTransform } from './stage/useStageTransform';
import { useStageShortcuts } from './stage/useStageShortcuts';
import { useStageRulers } from './stage/useStageRulers';
import { useStageLifecycle } from './stage/useStageLifecycle';
import { useStageBucket } from './stage/useStageBucket';
import { useStageSampling } from './stage/useStageSampling';
import { useStageNavigation } from './stage/useStageNavigation';
import { usePaintGuard } from './stage/usePaintGuard';
import { usePointerPress } from './stage/usePointerPress';
import { createToolPress } from './stage/createToolPress';
import { createPaintPress } from './stage/createPaintPress';
import { usePointerMotion } from './stage/usePointerMotion';
import { createToolDrag } from './stage/createToolDrag';
import { createPaintDrag } from './stage/createPaintDrag';
import { usePointerRelease } from './stage/usePointerRelease';
import { useStageCursor } from './stage/useStageCursor';
import { useStageWarmup } from './stage/useStageWarmup';
import { useStagePaint } from './stage/useStagePaint';
import { renderStage } from './stage/renderStage';

export const CanvasStage: React.FC<{ onOpenWheel: (origin: { x: number; y: number; pointerId: number }) => void }> = (
  props
) => {
  const scene = useStageScene();
  const surfaces = useStageSurfaces({ scene });
  const gesture = useStrokeSession();
  const feedback = useStageFeedback();
  const studyView = useStudyPreview({ scene, surfaces });
  const selection = useStageSelection({ scene });
  const crop = useStageCrop({ scene });
  const transformState = useStageTransform({ selection, scene, surfaces });
  useStageShortcuts({ transformState, selection, scene, gesture, feedback });
  const ruler = useStageRulers({ scene, gesture, transformState, studyView, surfaces, feedback });
  useStageLifecycle({ surfaces, feedback, gesture, selection, ruler, transformState, scene });
  const bucket = useStageBucket({ scene, feedback, selection, surfaces, gesture, transformState });
  const input = useStageSampling({ scene, ruler, surfaces, feedback });
  const navigation = useStageNavigation({ surfaces, scene });
  const blocking = usePaintGuard({ scene });
  const startPaint = createPaintPress({
    scene,
    blocking,
    bucket,
    feedback,
    selection,
    surfaces,
    gesture,
    input,
    ruler
  });
  const startTool = createToolPress({ wandRaster: bucket.wandRaster, scene, gesture, selection, blocking, surfaces, startPaint });
  const press = usePointerPress({
    gesture,
    studyView,
    transformState,
    props,
    scene,
    input,
    surfaces,
    navigation,
    feedback,
    crop,
    startTool
  });
  const cursorState = useStageCursor({ transformState, scene, gesture, blocking, studyView, feedback, surfaces, crop });
  const dragPaint = createPaintDrag({ selection, scene, gesture, surfaces, ruler, input, feedback });
  const dragTool = createToolDrag({ gesture, transformState, scene, crop, dragPaint });
  const motion = usePointerMotion({
    gesture,
    scene,
    bucket,
    ruler,
    surfaces,
    feedback,
    cursorState,
    transformState,
    selection,
    input,
    dragTool
  });
  const release = usePointerRelease({ gesture, transformState, scene, crop, selection, surfaces, feedback, ruler });
  useStageWarmup({ scene, gesture, transformState, studyView, surfaces });
  useStagePaint({ scene, gesture, surfaces, transformState, studyView, ruler, bucket, selection, crop });
  return renderStage({
    surfaces,
    ruler,
    studyView,
    transformState,
    scene,
    gesture,
    press,
    motion,
    release,
    bucket,
    feedback,
    cursorState,
    selection,
    crop,
    blocking,
    navigation
  });
};
