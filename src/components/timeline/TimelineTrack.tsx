import type { Dispatch, SetStateAction } from 'react';
import { useHarmonyStore } from '../../store/useHarmonyStore';
import { CAMERA_EFFECT_PRESETS } from '../../utils/cameraUtils';
import { visibleCelBlocks, mapExposureCells } from './exposures';
import { TAG_COLORS } from './TimelineHelpers';
import type { useTimelineGestures } from './useTimelineGestures';
import type { DrawingLayer } from '../../types/harmony';
import type { useTimelineMenus } from './TimelineMenus';
import type { useTimelineSelection } from './useTimelineSelection';

export type HoverPreview = { x: number; y: number; layerId: string; frame: number };

interface TrackProps {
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
  currentFrame: number;
  gestures: ReturnType<typeof useTimelineGestures>;
  selection: ReturnType<typeof useTimelineSelection>;
  setFrameMenu: ReturnType<typeof useTimelineMenus>['setFrameMenu'];
  setHoverPreview: Dispatch<SetStateAction<HoverPreview | null>>;
}

export function TimelineTrack({ layer, viewport, currentFrame, gestures, selection, setFrameMenu, setHoverPreview }: TrackProps) {
  const { visibleFrames, visStart, visEnd, totalFrames, timelineCellWidth, leftSpacerPx, gridWidth } = viewport;
  const { selRange, setSelRange, setHoveredCell, setTimelineFocus } = selection;
  const { frameFromClientX, movingCel, resizingCel, beginDrag, isScrubbing, draggingOnion } = gestures;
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
          const isCurr = f === currentFrame;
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
                  const anchor = prev && prev.layerId === layer.id ? prev.start : currentFrame;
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
              background: isCurr
                ? 'rgba(229, 57, 53, 0.22)'
                : hasHeldDrawing
                ? 'rgba(16, 185, 129, 0.16)'
                : 'transparent',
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
              <div
                onPointerDown={(e) => {
                  if (e.button !== 0 || layer.locked) return;
                  e.stopPropagation();
                  setActiveLayer(layer.id);
                  setCurrentFrame(f);
                  beginDrag(e, layer, f, 'camera');
                }}
                title={`Keyframe Câmera (Q${f}) • Zoom ${layer.cameraKeyframes[f].zoom.toFixed(2)}x • X:${Math.round(layer.cameraKeyframes[f].x)} Y:${Math.round(layer.cameraKeyframes[f].y)} • Rot ${Math.round(layer.cameraKeyframes[f].rotation)}° • ${layer.cameraKeyframes[f].easing || 'ease-in-out'} (Arraste para mover • Duplo clique para remover)`}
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

      {/* Continuous Cyan Span Bar between Camera Keyframes */}
      {layer.type === 'camera' &&
        layer.cameraKeyframes &&
        (() => {
          const keys = Object.keys(layer.cameraKeyframes)
            .map(Number)
            .filter((n) => Number.isFinite(n))
            .sort((a, b) => a - b);
          if (keys.length < 2) return null;
          const firstK = keys[0];
          const lastK = keys[keys.length - 1];
          return (
            <div
              style={{
                position: 'absolute',
                left: (firstK - 1) * timelineCellWidth + timelineCellWidth / 2,
                width: Math.max(2, (lastK - firstK) * timelineCellWidth),
                top: 11,
                height: 4,
                background: 'rgba(56, 189, 248, 0.45)',
                borderRadius: 2,
                pointerEvents: 'none',
                zIndex: 4
              }}
            />
          );
        })()}

      {/* Colored Effect Range Bars on Camera Track */}
      {layer.type === 'camera' &&
        layer.cameraEffects &&
        layer.cameraEffects
          .filter((fx) => fx.enabled)
          .map((fx, idx) => {
            const meta = CAMERA_EFFECT_PRESETS.find((p) => p.type === fx.type);
            const color = meta?.color || '#f59e0b';
            const startF = fx.wholeScene ? 1 : Math.max(1, fx.startFrame);
            const endF = fx.wholeScene
              ? totalFrames
              : Math.min(totalFrames, fx.startFrame + Math.max(1, fx.duration));
            const leftPx = (startF - 1) * timelineCellWidth;
            const widthPx = Math.max(timelineCellWidth, (endF - startF + 1) * timelineCellWidth);
            return (
              <div
                key={fx.id}
                title={`Efeito: ${fx.name} (${fx.wholeScene ? 'Cena toda' : `Q${startF}→Q${endF}`} • ${Math.round(fx.intensity)}%)`}
                style={{
                  position: 'absolute',
                  left: leftPx,
                  width: widthPx,
                  bottom: 2 + (idx % 2) * 4,
                  height: 3,
                  background: color,
                  borderRadius: 2,
                  opacity: 0.85,
                  pointerEvents: 'none',
                  zIndex: 5
                }}
              />
            );
          })}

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
}
