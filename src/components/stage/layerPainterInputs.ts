import type { useStageScene } from './useStageScene';
import type { useStageBucket } from './useStageBucket';
import type { useStrokeSession } from './useStrokeSession';
import type { useStageTransform } from './useStageTransform';
import type { useStageSurfaces } from './useStageSurfaces';
import type { useStageSelection } from './useStageSelection';
export type Inputs = {
  scene: ReturnType<typeof useStageScene>;
  bucket: Pick<ReturnType<typeof useStageBucket>, 'bucketMask'>;
  gesture: Pick<ReturnType<typeof useStrokeSession>, 'liquifySessionRef' | 'shiftLineAxisRef'>;
  transformState: Pick<
    ReturnType<typeof useStageTransform>,
    | 'transformActive'
    | 'transformCuts'
    | 'transformOrigBounds'
    | 'transformQuad'
    | 'mapStrokesToQuad'
    | 'transformOrigStrokes'
  >;
  surfaces: ReturnType<typeof useStageSurfaces>;
  selection: Pick<ReturnType<typeof useStageSelection>, 'lassoClosed' | 'selectionPolys' | 'lassoInverted'>;
};
