import { memo } from 'react';
import { useHarmonyStore } from '../../store/useHarmonyStore';
import { TimelineCameraRanges } from './TimelineCameraRanges';
import { visibleCelBlocks, mapExposureCells } from './exposures';
import { TAG_COLORS } from './TimelineHelpers';
import { CameraKeyframeDiamond, CurrentFrameTint, type TrackProps } from './TimelineTrackParts';

export type { HoverPreview } from './TimelineTrackParts';

export const TimelineTrack = memo(function TimelineTrack({
  layer, viewport, selRange, setSelRange, setHoveredCell, setTimelineFocus,
  frameFromClientX, beginDrag, isScrubbing, draggingOnion, resizingCel, movingCel,
  setFrameMenu, setHoverPreview
}: TrackProps) {
  const { visibleFrames, visStart, visEnd, totalFrames, timelineCellWidth, leftSpacerPx, gridWidth } = viewport;
  const { setActiveLayer, setCurrentFrame, deleteCameraKeyframe, setCameraKeyframe } = useHarmonyStore.getState();
  const isClipped = layer.type === 'drawing' && Boolean(layer.clippingMask);
  const preview = resizingCel?.layerId === layer.id
    ? { ...layer, celDurations: { ...layer.celDurations, [resizingCel.startFrame]: resizingCel.duration } }
    : layer;
  const celBlocks = visibleCelBlocks(preview, visStart, visEnd, totalFrames);

  return (
    <div
      style={{
        display: 'flex',
        width: gridWidth,
        height: 26,
        position: 'relative',
        background: isClipped ? 'rgba(244, 63, 94, 0.05)' : undefined,
        boxShadow: isClipped ? 'inset 2px 0 0 rgba(244, 63, 94, 0.55)' : undefined
      }}
    >
      {/* Background Grid Cells — Horizontally Virtualized + O(visible) exposure scan! */}
      {leftSpacerPx > 0 && <div style={{ width: leftSpacerPx, height: 26, flexShrink: 0 }} />}
      {mapExposureCells(preview, visibleFrames, celBlocks, (f, hasHeldDrawing) => {
          const isInSel =
            selRange &&
            selRange.layerId === layer.id &&
            f >= Math.min(selRange.start, selRange.end) &&
            f <= Math.max(selRange.start, selRange.end);

          return (
          <div
            key={f}
            onPointerEnter={() => setHoveredCell({ layerId: layer.id, frame: f })}
            onPointerLeave={() =>
              setHoveredCell((prev) =>
                prev && prev.layerId === layer.id && prev.frame === f ? null : prev
              )
            }
            onClick={(e) => {
              setFrameMenu(null);
              setTimelineFocus('frames');
              setActiveLayer(layer.id);
              if (e.shiftKey) {
                setSelRange((prev) => {
                  const anchor = prev && prev.layerId === layer.id
                    ? prev.start
                    : useHarmonyStore.getState().currentFrame;
                  return {
                    layerId: layer.id,
                    start: Math.min(anchor, f),
                    end: Math.max(anchor, f)
                  };
                });
              } else {
                setSelRange({ layerId: layer.id, start: f, end: f });
              }
              setCurrentFrame(f);
            }}
            onDoubleClick={(e) => {
              if (layer.type === 'camera' && !layer.locked) {
                e.stopPropagation();
                if (layer.cameraKeyframes?.[f]) {
                  deleteCameraKeyframe(layer.id, f);
                } else {
                  setCameraKeyframe(layer.id, f, {});
                }
              }
            }}
            onContextMenu={(e) => {
              e.preventDefault();
              setActiveLayer(layer.id);
              setCurrentFrame(f);
              if (layer.type !== 'camera') {
                setFrameMenu({ x: e.clientX, y: e.clientY, layerId: layer.id, frame: f });
              }
            }}
            style={{
              width: timelineCellWidth,
              height: 26,
              borderRight: '1px solid var(--studio-line)',
              position: 'relative',
              // Current-frame tint is the CurrentFrameTint overlay below.
              background: hasHeldDrawing ? 'rgba(16, 185, 129, 0.16)' : 'transparent',
              boxShadow: isInSel ? 'inset 0 0 0 3px var(--tl-selection-fill)' : undefined,
              outline: isInSel ? '1.5px solid var(--tl-selection)' : 'none',
              outlineOffset: -1,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer'
            }}
          >
            {hasHeldDrawing && (
              <div style={{ width: '100%', height: 2, background: 'rgba(16, 185, 129, 0.5)' }} />
            )}
            {layer.type === 'camera' && layer.cameraKeyframes?.[f] && (
              <CameraKeyframeDiamond layer={layer} frame={f} beginDrag={beginDrag} />
            )}
            {layer.keyframes?.[f] && (
              <div
                title="Motion Keyframe"
                style={{
                  width: 7,
                  height: 7,
                  background: '#f59e0b',
                  transform: 'rotate(45deg)',
                  position: 'absolute',
                  zIndex: 6
                }}
              />
            )}
          </div>
        );
      })}

      <CurrentFrameTint timelineCellWidth={timelineCellWidth} />

      {layer.type === 'camera' && (
        <TimelineCameraRanges layer={layer} timelineCellWidth={timelineCellWidth} totalFrames={totalFrames} />
      )}

      {/* Draggable & Resizable Cel Exposure Blocks (culled to horizontal viewport!) */}
      {layer.type !== 'folder' && layer.type !== 'camera' &&
        celBlocks
          .filter((cel) => cel.start + cel.dur - 1 >= visStart && cel.start <= visEnd)
          .map((cel) => {
          const tag = layer.frameTags?.[cel.start];
          const blockColor = tag
            ? TAG_COLORS[tag]
            : cel.hasStrokes
            ? 'var(--tl-cel)'
            : 'var(--tl-empty)';

          return (
            <div
              key={`cel-${layer.id}-${cel.start}`}
              className="exposure-bar"
              data-start={cel.start}
              data-duration={cel.dur}
              data-resizing={resizingCel?.layerId === layer.id && resizingCel.startFrame === cel.start}
              onPointerDown={(e) => {
                if (e.button !== 0) return;
                e.preventDefault();
                setHoverPreview(null);
                setTimelineFocus('frames');
                const clickedF = frameFromClientX(e.clientX);
                setActiveLayer(layer.id);
                setCurrentFrame(clickedF);
                if (e.shiftKey && selRange && selRange.layerId === layer.id) {
                  setSelRange({
                    layerId: layer.id,
                    start: Math.min(selRange.start, clickedF),
                    end: Math.max(selRange.end, clickedF)
                  });
                } else {
                  setSelRange({ layerId: layer.id, start: clickedF, end: clickedF });
                  beginDrag(e, layer, cel.start, 'move');
                }
              }}
              onPointerEnter={(e) => {
                const hovF = frameFromClientX(e.clientX);
                setHoveredCell({ layerId: layer.id, frame: hovF });
                if (!cel.hasStrokes || isScrubbing || draggingOnion || resizingCel || movingCel) return;
                const rect = e.currentTarget.getBoundingClientRect();
                setHoverPreview({
                  x: rect.left + rect.width / 2,
                  y: rect.top,
                  layerId: layer.id,
                  frame: cel.start
                });
              }}
              onPointerLeave={() => {
                setHoveredCell((prev) => (prev && prev.layerId === layer.id ? null : prev));
                setHoverPreview((prev) =>
                  prev && prev.layerId === layer.id && prev.frame === cel.start ? null : prev
                );
              }}
              onContextMenu={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setHoverPreview(null);
                const clickedF = frameFromClientX(e.clientX);
                setActiveLayer(layer.id);
                setCurrentFrame(clickedF);
                setFrameMenu({ x: e.clientX, y: e.clientY, layerId: layer.id, frame: clickedF });
              }}
              title={`Cel F${cel.start} (${cel.dur}f) — Clique em qualquer frame • Arraste para mover • Puxe a borda direita para estender`}
              style={{
                position: 'absolute',
                left: (cel.start - 1) * timelineCellWidth + 1,
                top: 4,
                width: cel.dur * timelineCellWidth - 2,
                height: 18,
                background: blockColor,
                border: '1px solid var(--tl-cel-edge)',
                borderRadius: 3,
                display: 'flex',
                alignItems: 'center',
                paddingLeft: 5,
                cursor: movingCel?.dragged ? 'grabbing' : 'pointer',
                zIndex: 3,
                pointerEvents: 'auto',
                touchAction: 'none',
                userSelect: 'none'
              }}
            >
              <div
                style={{
                  width: 6,
                  height: 6,
                  borderRadius: '50%',
                  background: cel.hasStrokes ? (tag ? '#fff' : 'var(--tl-ink)') : 'transparent',
                  border: cel.hasStrokes ? 'none' : '1.5px solid var(--tl-ink)',
                  flexShrink: 0
                }}
              />
              {cel.dur > 1 && <span className="exposure-span" />}
              {/* Right-edge Exposure Resize Handle */}
              <div
                onPointerDown={(e) => {
                  if (e.button !== 0 || layer.locked) return;
                  e.stopPropagation();
                  e.preventDefault();
                  setHoverPreview(null);
                  beginDrag(e, layer, cel.start, 'resize');
                }}
                className="exposure-grip"
                hidden={layer.locked}
                title="Arraste para ajustar a duração da exposição"
                style={{
                  position: 'absolute',
                  right: 0,
                  top: 0,
                  bottom: 0,
                  width: Math.min(7, Math.max(4, Math.floor(timelineCellWidth * 0.35))),
                  cursor: 'ew-resize',
                  borderRadius: '0 2px 2px 0',
                  touchAction: 'none',
                  userSelect: 'none'
                }}
              />
            </div>
          );
        })}
    </div>
  );
});
