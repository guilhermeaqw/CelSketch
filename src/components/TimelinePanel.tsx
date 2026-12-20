import { useLayerReveal } from './layerReveal';
import { TimelineLayerLabel } from './timeline/TimelineLayerLabel';
import { TimelineTrack, type HoverPreview } from './timeline/TimelineTrack';
import { TimelineMenus, useTimelineMenus } from './timeline/TimelineMenus';
import { useTimelinePlayback } from './timeline/useTimelinePlayback';
import { useTimelineGestures } from './timeline/useTimelineGestures';
import { TimelineToolbar } from './timeline/TimelineToolbar';
import { TimelineLayerHeader } from './timeline/TimelineLayerHeader';
import { TimelineAudioRow } from './timeline/TimelineAudioRow';
import { useTimelineViewport } from './timeline/useTimelineViewport';
import { useFollowPlayhead, useTimelineWheelZoom } from './timeline/useTimelineScroll';
import { useTimelineRows } from './timeline/useTimelineRows';
import { useStudio } from '../store/illustration';
import { useLayoutStore } from '../store/panelLayout';
import { useLayerDrag } from './useLayerDrag';
import './TimelinePanel.css';
import { TimelineRuler, RULER_HEIGHT } from './timeline/TimelineRuler';
import { useTimelineSelection } from './timeline/useTimelineSelection';
import React, { useCallback, useEffect, useState, useRef } from 'react';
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
  const toggleControls = useCallback(() => setFullControls(value => !value), []);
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

  const { layers, clips, visibleRows } = useTimelineRows();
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

  const activeLayer = layers.find((l) => l.id === activeLayerId);

  const { audioRef, triggerAudioScrub } = useTimelinePlayback({ audioTrack, currentFrame, fps, isPlaying });

  useTimelineWheelZoom(scrollContainerRef);

  const gestures = useTimelineGestures({
    hidden, rulerRef, currentFrame, totalFrames, timelineCellWidth, triggerAudioScrub,
    savedStart, savedEnd, selectDestination: selection.selectDestination
  });
  const {
    beginRuler, isScrubbing, draggingOnion, playStart, playEnd, resizingCel, movingCel
  } = gestures;

  useFollowPlayhead({
    scrollContainerRef, currentFrame, timelineCellWidth, isScrubbing, layerColumnWidth
  });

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

  const { rowWindow, viewport, syncVisibleFrames } = useTimelineViewport({
    scrollContainerRef, hidden, layerColumnWidth, timelineCellWidth, totalFrames
  });
  useLayerReveal(scrollContainerRef, { rows: visibleRows, rulerHeight: RULER_HEIGHT, hidden, sync: syncVisibleFrames });
  const { gridWidth, leftSpacerPx, visibleFrames } = viewport;

  const dragDuration = resizingCel?.duration ?? 0;
  return (
    <div ref={timelineRootRef} className="timeline-pane" data-compact-tracks={compact}>
      <TimelineToolbar
        activeLayerId={activeLayerId} selRange={selRange}
        totalFrames={totalFrames} timelineCellWidth={timelineCellWidth}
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
              animation={animation} layersVisible={layersVisible} toggleControls={toggleControls}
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
                  layer={layer} viewport={viewport}
                  selRange={selRange?.layerId === layer.id ? selRange : null}
                  setSelRange={selection.setSelRange}
                  setHoveredCell={selection.setHoveredCell}
                  setTimelineFocus={setTimelineFocus}
                  frameFromClientX={gestures.frameFromClientX}
                  beginDrag={gestures.beginDrag}
                  isScrubbing={isScrubbing}
                  draggingOnion={draggingOnion}
                  resizingCel={resizingCel?.layerId === layer.id ? resizingCel : null}
                  movingCel={movingCel}
                  setFrameMenu={menus.setFrameMenu}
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
