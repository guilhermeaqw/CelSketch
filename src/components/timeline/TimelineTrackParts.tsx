import type { Dispatch, SetStateAction } from 'react';
import { useHarmonyStore } from '../../store/useHarmonyStore';
import type { useTimelineGestures } from './useTimelineGestures';
import type { DrawingLayer } from '../../types/harmony';
import type { useTimelineMenus } from './TimelineMenus';
import type { useTimelineSelection } from './useTimelineSelection';

export type HoverPreview = { x: number; y: number; layerId: string; frame: number };

export interface TrackProps {
  layer: DrawingLayer;
  viewport: {
    visibleFrames: number[];
    visStart: number;
    visEnd: number;
    totalFrames: number;
    timelineCellWidth: number;
    leftSpacerPx: number;
    gridWidth: number;
  };
  // Discrete, per-row props only: no currentFrame and no whole gestures/
  // selection objects, so a playback tick (or a resize drag on another row)
  // leaves every memoized track untouched. selRange/resizingCel arrive
  // already filtered to this layer (null for other rows).
  selRange: ReturnType<typeof useTimelineSelection>['selRange'];
  setSelRange: ReturnType<typeof useTimelineSelection>['setSelRange'];
  setHoveredCell: ReturnType<typeof useTimelineSelection>['setHoveredCell'];
  setTimelineFocus: ReturnType<typeof useTimelineSelection>['setTimelineFocus'];
  frameFromClientX: ReturnType<typeof useTimelineGestures>['frameFromClientX'];
  beginDrag: ReturnType<typeof useTimelineGestures>['beginDrag'];
  isScrubbing: boolean;
  draggingOnion: ReturnType<typeof useTimelineGestures>['draggingOnion'];
  resizingCel: ReturnType<typeof useTimelineGestures>['resizingCel'];
  movingCel: ReturnType<typeof useTimelineGestures>['movingCel'];
  setFrameMenu: ReturnType<typeof useTimelineMenus>['setFrameMenu'];
  setHoverPreview: Dispatch<SetStateAction<HoverPreview | null>>;
}

// The current-frame cell tint used to be painted per cell, which forced the
// whole grid to re-render on every playback frame. One overlay per row now
// subscribes on its own; the cells, cel blocks (zIndex 3) and keyframe
// diamonds (zIndex 6/8) still paint above it, as they did over the cell bg.
export function CurrentFrameTint({ timelineCellWidth }: { timelineCellWidth: number }) {
  const currentFrame = useHarmonyStore(s => s.currentFrame);
  return (
    <div
      aria-hidden
      style={{
        position: 'absolute',
        left: (currentFrame - 1) * timelineCellWidth,
        top: 0,
        width: timelineCellWidth,
        height: 26,
        background: 'rgba(229, 57, 53, 0.22)',
        pointerEvents: 'none'
      }}
    />
  );
}

// Camera keyframe diamond: only its color depends on the current frame, so
// it subscribes to that boolean alone and flips without touching the grid.
export function CameraKeyframeDiamond({ layer, frame, beginDrag }: {
  layer: DrawingLayer;
  frame: number;
  beginDrag: TrackProps['beginDrag'];
}) {
  const isCurr = useHarmonyStore(s => s.currentFrame === frame);
  const keyframe = layer.cameraKeyframes?.[frame];
  if (!keyframe) return null;
  return (
    <div
      onPointerDown={(e) => {
        if (e.button !== 0 || layer.locked) return;
        e.stopPropagation();
        const { setActiveLayer, setCurrentFrame } = useHarmonyStore.getState();
        setActiveLayer(layer.id);
        setCurrentFrame(frame);
        beginDrag(e, layer, frame, 'camera');
      }}
      title={`Keyframe Câmera (Q${frame}) • Zoom ${keyframe.zoom.toFixed(2)}x • X:${Math.round(keyframe.x)} Y:${Math.round(keyframe.y)} • Rot ${Math.round(keyframe.rotation)}° • ${keyframe.easing || 'ease-in-out'} (Arraste para mover • Duplo clique para remover)`}
      style={{
        width: 9,
        height: 9,
        background: isCurr ? '#f59e0b' : '#38bdf8',
        border: '1px solid #0c4a6e',
        transform: 'rotate(45deg)',
        position: 'absolute',
        zIndex: 8,
        cursor: 'grab',
        boxShadow: '0 0 4px rgba(56, 189, 248, 0.7)'
      }}
    />
  );
}
