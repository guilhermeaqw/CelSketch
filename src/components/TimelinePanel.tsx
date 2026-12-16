import { TimelineLayerLabel } from './timeline/TimelineLayerLabel';
import { TimelineTrack, type HoverPreview } from './timeline/TimelineTrack';
import { TimelineMenus, useTimelineMenus } from './timeline/TimelineMenus';
import { useTimelinePlayback } from './timeline/useTimelinePlayback';
import { useTimelineGestures } from './timeline/useTimelineGestures';
import { TimelineToolbar } from './timeline/TimelineToolbar';
import { TimelineLayerHeader } from './timeline/TimelineLayerHeader';
import { TimelineAudioRow } from './timeline/TimelineAudioRow';
import { useTimelineViewport } from './timeline/useTimelineViewport';
import { compositionOrder } from '../utils/adjustmentStack';
import { useStudio } from '../store/illustration';
import { useLayoutStore } from '../store/panelLayout';
import { useLayerDrag } from './useLayerDrag';
import { usePanelLayers } from './LayerThumbnail';
import './TimelinePanel.css';
import { TimelineRuler, RULER_HEIGHT } from './timeline/TimelineRuler';
import { useTimelineSelection } from './timeline/useTimelineSelection';
import React, { useEffect, useState, useRef } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useHarmonyStore } from '../store/useHarmonyStore';
import { CelHoverPreview } from './timeline/TimelineHelpers';

export const TimelinePanel = React.memo(function TimelinePanel({ hidden = false }: { hidden?: boolean }) {
  const animation = useStudio(s => s.workspace === 'animation');
  const layersVisible = useLayoutStore(({ animation: layout }) => {
    if (!animation || hidden || layout.hidden.includes('layers')) return false;
    const group = layout.groups.find(g => g.tabs.includes('layers'));
    if (!group) return false;
    // PanelWorkspace falls back to the first available tab when the active one is hidden.
    return layout.hidden.includes(group.active)
      ? group.tabs.find(tab => !layout.hidden.includes(tab)) === 'layers'
      : group.active === 'layers';
  });
  const [fullControls, setFullControls] = useState(false);
  const compact = layersVisible && !fullControls;
  const layerColumnWidth = compact ? 156 : 232;
  const beginMove = useLayerDrag();
  const [editingLayerId, setEditingLayerId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');
  const menus = useTimelineMenus();
  const { createAdjustment } = menus;
  const timelineRootRef = useRef<HTMLDivElement>(null);

  const [hoverPreview, setHoverPreview] = useState<HoverPreview | null>(null);
  const selection = useTimelineSelection(hidden, setHoverPreview);
  const { selRange, setTimelineFocus } = selection;

  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const rulerRef = useRef<HTMLDivElement>(null);

  const layers = usePanelLayers('timeline');
  const clips = React.useMemo(() => {
    const byChild = new Map<string, (typeof layers)[number]>();
    const bases = new Set<string>();
    let base: (typeof layers)[number] | undefined;
    for (const item of compositionOrder(layers.filter(l => l.type !== 'camera').reverse())) {
      if (!item.clippingMask) {
        base = item.type === 'drawing' && !item.adjustment ? item : undefined;
      } else if (base) {
        byChild.set(item.id, base);
        bases.add(base.id);
      }
    }
    return { byChild, bases };
  }, [layers]);
  const previewLayer = useHarmonyStore(s => hoverPreview
    ? s.layers.find(layer => layer.id === hoverPreview.layerId)
    : undefined);
  const {
    canvasWidth,
    canvasHeight,
    activeLayerId,
    selectedLayerIds,
    audioTrack,
    timelineMarkers,
    timelineCellWidth,
    currentFrame,
    totalFrames,
    playStart: savedStart,
    playEnd: savedEnd,
    fps,
    isPlaying,
    loopPlayback,
    onionSkin,
    onionPrev,
    onionNext
  } = useHarmonyStore(
    useShallow((s) => ({
      canvasWidth: s.canvasWidth,
      canvasHeight: s.canvasHeight,
      activeLayerId: s.activeLayerId,
      selectedLayerIds: s.selectedLayerIds,
      audioTrack: s.audioTrack,
      timelineMarkers: s.timelineMarkers,
      timelineCellWidth: s.timelineCellWidth,
      currentFrame: s.currentFrame,
      totalFrames: s.totalFrames,
      playStart: s.playStart,
      playEnd: s.playEnd,
      fps: s.fps,
      isPlaying: s.isPlaying,
      loopPlayback: s.loopPlayback,
      onionSkin: s.onionSkin,
      onionPrev: s.onionPrev,
      onionNext: s.onionNext
    }))
  );


  const { setTimelineCellWidth } = useHarmonyStore.getState();

  const activeLayer = layers.find((l) => l.id === activeLayerId);

  const { audioRef, triggerAudioScrub } = useTimelinePlayback({ audioTrack, currentFrame, fps, isPlaying });

  // Native non-passive wheel listener for Ctrl+Wheel horizontal Timeline zoom (prevents Chromium page zoom)
  useEffect(() => {
    const scroller = scrollContainerRef.current;
    if (!scroller) return;
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        const cur = useHarmonyStore.getState().timelineCellWidth;
        setTimelineCellWidth(cur + (e.deltaY < 0 ? 3 : -3));
      }
    };
    scroller.addEventListener('wheel', onWheel, { passive: false });
    return () => scroller.removeEventListener('wheel', onWheel);
  }, [setTimelineCellWidth]);

  const gestures = useTimelineGestures({
    hidden, rulerRef, currentFrame, totalFrames, timelineCellWidth, triggerAudioScrub,
    savedStart, savedEnd, selectDestination: selection.selectDestination
  });
  const {
    beginRuler, isScrubbing, draggingOnion, playStart, playEnd, resizingCel, movingCel
  } = gestures;

  // Auto-Scroll Timeline horizontally via rAF to keep the red Playhead visible with ZERO synchronous layout thrash
  useEffect(() => {
    if (isScrubbing) return;
    const id = window.requestAnimationFrame(() => {
      const scroller = scrollContainerRef.current;
      if (!scroller) return;
      const playheadX = (currentFrame - 1) * timelineCellWidth;
      const visibleTrackWidth = Math.max(60, scroller.clientWidth - layerColumnWidth);
      const margin = Math.min(48, visibleTrackWidth * 0.2);

      if (playheadX < scroller.scrollLeft + margin) {
        scroller.scrollLeft = Math.max(0, playheadX - margin);
      } else if (playheadX + timelineCellWidth > scroller.scrollLeft + visibleTrackWidth - margin) {
        scroller.scrollLeft = playheadX + timelineCellWidth - visibleTrackWidth + margin;
      }
    });
    return () => window.cancelAnimationFrame(id);
  }, [currentFrame, timelineCellWidth, isScrubbing, layerColumnWidth]);

  // Clear timeline focus when user clicks outside the Timeline panel
  useEffect(() => {
    const onDocPointerDown = (e: PointerEvent) => {
      if (timelineRootRef.current && !timelineRootRef.current.contains(e.target as Node)) {
        setTimelineFocus(null);
      }
    };
    window.addEventListener('pointerdown', onDocPointerDown);
    return () => window.removeEventListener('pointerdown', onDocPointerDown);
  }, [setTimelineFocus]);

  const { rowWindow, viewport } = useTimelineViewport({
    scrollContainerRef, hidden, layerColumnWidth, timelineCellWidth, totalFrames
  });
  const { gridWidth, leftSpacerPx, visibleFrames } = viewport;

  // Filter out children of collapsed folders
  const visibleRows = React.useMemo(() => {
    const collapsed = new Set(layers.filter(l => l.type === 'folder' && l.collapsed).map(l => l.id));
    return layers.filter(layer => !layer.parentId || !collapsed.has(layer.parentId));
  }, [layers]);

  const dragDuration = resizingCel?.duration ?? 0;
  return (
    <div ref={timelineRootRef} className="timeline-pane" data-compact-tracks={compact}>
      <TimelineToolbar
        activeLayerId={activeLayerId} selRange={selRange} timelineMarkers={timelineMarkers}
        currentFrame={currentFrame} totalFrames={totalFrames} timelineCellWidth={timelineCellWidth}
        playStart={playStart} playEnd={playEnd} fps={fps} isPlaying={isPlaying} loopPlayback={loopPlayback}
        onionSkin={onionSkin} onionPrev={onionPrev} onionNext={onionNext}
      />

      {/* Unified Timeline Body: Single Synchronized Scroll Container (Sticky Left Layer Column + Sticky Top Ruler) */}
      <div
        ref={scrollContainerRef} data-layer-list
        style={{
          flex: 1,
          minHeight: 0,
          overflow: 'auto',
          position: 'relative',
          background: 'var(--bg-app)'
        }}
      >
        <div style={{ width: layerColumnWidth + gridWidth, minHeight: '100%', position: 'relative' }}>
          {/* Sticky Top Header Row (Layers Header + Frame Ruler) */}
          <div
            style={{
              display: 'flex',
              height: RULER_HEIGHT,
              width: layerColumnWidth + gridWidth,
              position: 'sticky',
              top: 0,
              zIndex: 20,
              background: 'var(--bg-panel-header)',
              borderBottom: '1px solid var(--studio-line)'
            }}
          >
            <TimelineLayerHeader
              layerColumnWidth={layerColumnWidth} compact={compact} layerCount={layers.length}
              animation={animation} layersVisible={layersVisible} toggleControls={() => setFullControls(!fullControls)}
              createAdjustment={createAdjustment} activeLayerId={activeLayerId}
              activeLayer={activeLayer} selectedLayerIds={selectedLayerIds}
            />

            <TimelineRuler
              rulerRef={rulerRef}
              gridWidth={gridWidth}
              timelineCellWidth={timelineCellWidth}
              leftSpacerPx={leftSpacerPx}
              visibleFrames={visibleFrames}
              currentFrame={currentFrame}
              totalFrames={totalFrames}
              playStart={playStart}
              playEnd={playEnd}
              onionSkin={onionSkin}
              onionPrev={onionPrev}
              onionNext={onionNext}
              timelineMarkers={timelineMarkers}
              beginRuler={beginRuler}
              setHoverPreview={setHoverPreview}
            />
          </div>

          {/* Continuous Vertical Red Playhead Line across all layers (slides cleanly under sticky left column!) */}
          <div
            style={{
              position: 'absolute',
              top: RULER_HEIGHT,
              bottom: 0,
              left: layerColumnWidth + (currentFrame - 1) * timelineCellWidth + timelineCellWidth / 2 - 1,
              width: 2,
              background: '#ef4444',
              boxShadow: '0 0 4px rgba(239, 68, 68, 0.55)',
              pointerEvents: 'none',
              zIndex: 10
            }}
          />

          {/* Synchronized Layer + Frames Rows (100% locked together on scroll!) */}
          <div style={{ height: Math.min(rowWindow.first, visibleRows.length) * 26 }} />
          {hidden ? <div style={{height: Math.max(0, Math.min(rowWindow.end, visibleRows.length) - rowWindow.first) * 26}} /> : visibleRows.slice(rowWindow.first, rowWindow.end).map(layer => {
            return (
              <div
                key={`row-${layer.id}`}
                style={{
                  display: 'flex',
                  height: 26,
                  width: layerColumnWidth + gridWidth,
                  borderBottom: '1px solid var(--studio-line)',
                  background:
                    layer.type === 'camera'
                      ? 'rgba(14, 116, 144, 0.14)'
                      : layer.type === 'folder'
                      ? 'var(--bg-panel-header)'
                      : 'transparent'
                }}
              >
                <TimelineLayerLabel
                  layer={layer} activeLayerId={activeLayerId} selectedLayerIds={selectedLayerIds}
                  clipBaseLayer={clips.byChild.get(layer.id)} isClipBase={clips.bases.has(layer.id)}
                  compact={compact} layerColumnWidth={layerColumnWidth} beginMove={beginMove}
                  menus={menus} setTimelineFocus={setTimelineFocus}
                  editingLayerId={editingLayerId} setEditingLayerId={setEditingLayerId}
                  editingName={editingName} setEditingName={setEditingName}
                />
                <TimelineTrack
                  layer={layer} viewport={viewport} currentFrame={currentFrame}
                  selection={selection} gestures={gestures} setFrameMenu={menus.setFrameMenu}
                  setHoverPreview={setHoverPreview}
                />
              </div>
            );
          })}
          <div style={{ height: Math.max(0, visibleRows.length - rowWindow.end) * 26 }} />
          {/* Aligned Audio Track & Waveform Row (locked 1:1 with frame grid & scroll!) */}
          {audioTrack && (
            <TimelineAudioRow
              audioRef={audioRef} audioTrack={audioTrack} layerColumnWidth={layerColumnWidth}
              gridWidth={gridWidth} timelineCellWidth={timelineCellWidth} fps={fps}
            />
          )}
        </div>
      </div>

      {resizingCel && (
        <output className="exposure-readout" style={{
          left: Math.max(4, Math.min(resizingCel.x - 45, window.innerWidth - 150)),
          top: Math.max(4, resizingCel.y - 28)
        }}>
          {dragDuration} {dragDuration === 1 ? 'quadro' : 'quadros'} · {resizingCel.startFrame}–{resizingCel.startFrame + dragDuration - 1}
        </output>
      )}
      <TimelineMenus menus={menus} selection={selection} layers={layers}
        selectedLayerIds={selectedLayerIds} totalFrames={totalFrames} />
      {/* Floating Cel Hover Thumbnail Preview */}
      {hoverPreview && !isScrubbing && !draggingOnion && !resizingCel && !movingCel && (() => {
        if (!previewLayer) return null;
        return (
          <CelHoverPreview
            layer={previewLayer}
            frame={hoverPreview.frame}
            canvasWidth={canvasWidth}
            canvasHeight={canvasHeight}
            x={hoverPreview.x}
            y={hoverPreview.y}
          />
        );
      })()}
    </div>
  );
});
