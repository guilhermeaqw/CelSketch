import { TimelineLayerLabel } from './timeline/TimelineLayerLabel';
import { TimelineTrack, type HoverPreview } from './timeline/TimelineTrack';
import { TimelineMenus, useTimelineMenus } from './timeline/TimelineMenus';
import { useTimelinePlayback } from './timeline/useTimelinePlayback';
import { useTimelineGestures } from './timeline/useTimelineGestures';
import { TimelinePopover } from './timeline/TimelinePopover';
import { compositionOrder } from '../utils/adjustmentStack';
import { useStudio } from '../store/illustration';
import { useLayoutStore } from '../store/panelLayout';
import { useLayerDrag } from './useLayerDrag';
import { usePanelLayers } from './LayerThumbnail';
import './TimelinePanel.css';
import { TimelineRuler, RULER_HEIGHT } from './timeline/TimelineRuler';
import { useTimelineSelection } from './timeline/useTimelineSelection';
import React, { useEffect, useState, useRef, useCallback } from 'react';
import {
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Repeat,
  Plus,
  FolderPlus,
  SlidersHorizontal,
  Copy,
  Layers,
  Trash2,
  Volume2,
  CopyPlus,
  Eraser,
  ZoomIn,
  ZoomOut,
  Flag,
  Video
} from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { useHarmonyStore } from '../store/useHarmonyStore';
import { CelHoverPreview, SafeNumInput, formatTimecode } from './timeline/TimelineHelpers';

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
  const [rowWindow, setRowWindow] = useState({ first: 0, end: 14 });
  const [showTimecode, setShowTimecode] = useState(false);
  const beginMove = useLayerDrag();
  const [editingLayerId, setEditingLayerId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');
  const menus = useTimelineMenus();
  const { createAdjustment } = menus;
  const timelineRootRef = useRef<HTMLDivElement>(null);

  const [hoverPreview, setHoverPreview] = useState<HoverPreview | null>(null);
  const selection = useTimelineSelection(hidden, setHoverPreview);
  const { selRange, setTimelineFocus } = selection;

  const rulerRef = useRef<HTMLDivElement>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  // Horizontal window virtualization: renders ONLY visible frame columns + 12-frame overscan (10x-15x fewer DOM nodes!)
  const [visRange, setVisRange] = useState<{ start: number; end: number }>({ start: 1, end: 80 });
  const scrollRafRef = useRef<number | null>(null);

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

  // Actions are stable function references in Zustand — reading once via getState() avoids re-renders!
  const {
    nextFrame, prevFrame, setFps, setTotalFrames, setPlayRange, togglePlay,
    toggleLoop, toggleOnionSkin, addLayer, addFolderLayer, addCameraLayer, duplicateLayer,
    mergeLayerDown, mergeSelectedLayers, deleteSelectedLayers, toggleLayerClippingMask,
    setLayerBlendMode, setSelectedLayersOpacity, setTimelineMarker, setTimelineCellWidth,
    deleteFrameRange, setAudioTrack, duplicateFrameToNext, insertFrameAfterCurrent, clearCurrentFrame
  } = useHarmonyStore.getState();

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

  // Sync horizontal virtualized frame window on scroll, resize, zoom, or totalFrames change
  const syncVisibleFrames = useCallback(() => {
    const el = scrollContainerRef.current;
    if (!el || hidden) return;
    const viewW = Math.max(320, el.clientWidth - layerColumnWidth);
    const first = Math.max(0, Math.floor(el.scrollTop / 26) - 3);
    const rowEnd = first + Math.ceil(el.clientHeight / 26) + 7;
    setRowWindow(prev => prev.first === first && prev.end === rowEnd ? prev : { first, end: rowEnd });
    const scrollX = Math.max(0, el.scrollLeft);
    const overscan = 12;
    const start = Math.max(1, Math.floor(scrollX / timelineCellWidth) + 1 - overscan);
    const end = Math.min(totalFrames, Math.ceil((scrollX + viewW) / timelineCellWidth) + 1 + overscan);
    setVisRange((prev) => (prev.start === start && prev.end === end ? prev : { start, end }));
  }, [timelineCellWidth, totalFrames, hidden, layerColumnWidth]);

  useEffect(() => {
    syncVisibleFrames();
    const el = scrollContainerRef.current;
    if (!el) return;
    const onScroll = () => {
      if (scrollRafRef.current !== null) return;
      scrollRafRef.current = window.requestAnimationFrame(() => {
        scrollRafRef.current = null;
        syncVisibleFrames();
      });
    };
    el.addEventListener('scroll', onScroll, { passive: true });
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver === 'function') {
      ro = new ResizeObserver(() => syncVisibleFrames());
      ro.observe(el);
    }
    return () => {
      el.removeEventListener('scroll', onScroll);
      ro?.disconnect();
      if (scrollRafRef.current !== null) {
        window.cancelAnimationFrame(scrollRafRef.current);
        scrollRafRef.current = null;
      }
    };
  }, [syncVisibleFrames]);

  // Filter out children of collapsed folders
  const visibleRows = React.useMemo(() => {
    const collapsed = new Set(layers.filter(l => l.type === 'folder' && l.collapsed).map(l => l.id));
    return layers.filter(layer => !layer.parentId || !collapsed.has(layer.parentId));
  }, [layers]);

  const visStart = Math.max(1, Math.min(totalFrames, visRange.start));
  const visEnd = Math.max(visStart, Math.min(totalFrames, visRange.end));
  const visibleFrames = Array.from({ length: visEnd - visStart + 1 }, (_, i) => visStart + i);
  const leftSpacerPx = (visStart - 1) * timelineCellWidth;
  const gridWidth = totalFrames * timelineCellWidth;

  const viewport = { gridWidth, leftSpacerPx, visStart, visEnd, visibleFrames, timelineCellWidth, totalFrames };
  const dragDuration = resizingCel?.duration ?? 0;
  return (
    <div ref={timelineRootRef} className="timeline-pane" data-compact-tracks={compact}>
      <div className="timeline-controls" role="group" aria-label="Linha do tempo">
        <div className="timeline-control-group">
          <button className="icon-btn" onClick={insertFrameAfterCurrent} title="Inserir Frame (+ Frame)">
            <Plus size={12} />
            <span>Frame</span>
          </button>
          <button className="icon-btn" onClick={duplicateFrameToNext} title="Duplicar Frame para Próximo (F6)">
            <CopyPlus size={12} />
          </button>
          <TimelinePopover label="Mais">
            <button
              className="icon-btn"
              onClick={() => {
                if (selRange && selRange.layerId === activeLayerId) {
                  deleteFrameRange(selRange.layerId, selRange.start, selRange.end);
                } else {
                  deleteFrameRange(activeLayerId, currentFrame, currentFrame);
                }
              }}
              title="Deletar Frame Selecionado (Delete)"
            >
              <Trash2 size={12} /> Excluir quadro
            </button>
            <button className="icon-btn" onClick={clearCurrentFrame} title="Limpar Frame Atual">
              <Eraser size={12} /> Limpar quadro
            </button>
            <button className="icon-btn" title="Adicionar marcador" onClick={() => {
              const text = window.prompt(`Marcador no quadro ${currentFrame} (deixe vazio para remover):`, timelineMarkers[currentFrame] || '');
              if (text !== null) setTimelineMarker(currentFrame, text);
            }}>
              <Flag size={12} /> Marcador
            </button>
          </TimelinePopover>
        </div>
        <div className="timeline-control-group timeline-transport" role="group" aria-label="Reprodução">
          <button className="icon-btn" onClick={prevFrame} title="Frame Anterior (←)">
            <SkipBack size={13} />
          </button>
          <button
            className={`icon-btn timeline-play ${isPlaying ? 'active' : ''}`}
            aria-label={isPlaying ? "Pausar" : "Reproduzir"}
            onClick={togglePlay}
            title="Play / Pause (Shift+Space)"
          >
            {isPlaying ? <Pause size={13} /> : <Play size={13} />}
          </button>
          <button className="icon-btn" onClick={nextFrame} title="Próximo Frame (→)">
            <SkipForward size={13} />
          </button>
          <button
            className={`icon-btn ${loopPlayback ? 'active' : ''}`}
            aria-pressed={loopPlayback}
            onClick={toggleLoop}
            title="Loop"
          >
            <Repeat size={12} />
          </button>
          <div style={{ width: 1, height: 14, background: 'var(--studio-line)', margin: '0 2px' }} />
          <button
            className={`icon-btn ${onionSkin ? 'active' : ''}`}
            aria-pressed={onionSkin}
            onClick={toggleOnionSkin}
            title={`Onion Skin: ${onionSkin ? 'ATIVO' : 'DESATIVADO'} (${onionPrev} ant / ${onionNext} post)`}
            style={{ gap: 4 }}
          >
            <Layers size={12} />
            <span style={{ fontSize: 10.5 }}>Onion</span>
          </button>
          <button
            type="button"
            className="timeline-counter"
            title={showTimecode ? 'Mostrar número do quadro' : 'Mostrar timecode'}
            onClick={() => setShowTimecode(value => !value)}
          >
            {showTimecode ? formatTimecode(currentFrame, fps) : `Quadro ${currentFrame}`}
          </button>
        </div>
        <div className="timeline-control-group">
          <TimelinePopover label={`${fps} fps`}>
              <label style={{ display: 'flex', alignItems: 'center', gap: 3 }} title="Frame de Início do Playback">
                <span style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>Início</span>
                <SafeNumInput
                  value={playStart}
                  min={1}
                  max={totalFrames}
                  width={42}
                  onCommit={(v) => setPlayRange(v, Math.max(v, playEnd))}
                />
              </label>
              <label style={{ display: 'flex', alignItems: 'center', gap: 3 }} title="Frame de Fim do Playback">
                <span style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>Fim</span>
                <SafeNumInput
                  value={playEnd}
                  min={playStart}
                  max={totalFrames}
                  width={42}
                  onCommit={(v) => setPlayRange(playStart, v)}
                />
              </label>
              <div style={{ width: 1, height: 14, background: 'var(--studio-line)' }} />
              <label style={{ display: 'flex', alignItems: 'center', gap: 3 }} title="Total de Frames da Cena">
                <span style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>Frames</span>
                <SafeNumInput
                  value={totalFrames}
                  min={1}
                  max={1000}
                  width={46}
                  onCommit={(v) => setTotalFrames(v)}
                />
              </label>
              <label style={{ display: 'flex', alignItems: 'center', gap: 3 }} title="Quadros por Segundo (FPS)">
                <span style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>FPS</span>
                <SafeNumInput
                  value={fps}
                  min={1}
                  max={120}
                  width={38}
                  onCommit={(v) => setFps(v)}
                />
              </label>
          </TimelinePopover>
          <button
            className="icon-btn"
            onClick={() => setTimelineCellWidth(timelineCellWidth - 4)}
            title="Diminuir Zoom da Timeline"
          >
            <ZoomOut size={12} />
          </button>
          <button
            className="icon-btn"
            onClick={() => setTimelineCellWidth(timelineCellWidth + 4)}
            title="Aumentar Zoom da Timeline"
          >
            <ZoomIn size={12} />
          </button>
        </div>
      </div>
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
            {/* Sticky Top-Left Corner: Layers Count */}
            <div
              style={{
                width: layerColumnWidth,
                height: RULER_HEIGHT,
                flexShrink: 0,
                position: 'sticky',
                left: 0,
                zIndex: 25,
                background: 'var(--bg-panel-header)',
                borderRight: '1px solid var(--studio-line)',
                padding: '0 8px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                fontSize: 10.5,
                color: 'var(--text-muted)'
              }}
            >
              <TimelinePopover label={compact ? 'Faixas' : `Camadas (${layers.length})`}>
                {animation && (layersVisible ? (
                  <button className="icon-btn" onClick={() => setFullControls(!fullControls)}>
                    {compact ? 'Mostrar controles de camada' : 'Compactar faixas'}
                  </button>
                ) : (
                  <button className="icon-btn" onClick={() => useLayoutStore.getState().reveal('animation', 'layers')}>
                    Mostrar painel Camadas
                  </button>
                ))}
                <button className="icon-btn" onClick={() => addLayer()} title="Nova Layer">
                  <Plus size={13} /> Nova camada
                </button>
                <button className="icon-btn" onClick={()=>window.dispatchEvent(new Event('celsketch:layer-graph'))}>Nós de camadas</button>
                <button className="icon-btn" onClick={createAdjustment}>
                  <SlidersHorizontal size={13} /> Nova camada de ajuste
                </button>
                <button className="icon-btn" onClick={() => addFolderLayer()} title="Nova Pasta de Layers">
                  <FolderPlus size={13} /> Nova pasta
                </button>
                <button
                  className="icon-btn"
                  onClick={() => addCameraLayer()}
                  title="Adicionar / Selecionar Câmera 2D Animável (Pan, Zoom, Rotação e Tremor)"
                  style={{ color: '#38bdf8' }}
                >
                  <Video size={13} /> Câmera
                </button>
                <button className="icon-btn" onClick={() => duplicateLayer(activeLayerId)} title="Duplicar Layer">
                  <Copy size={12} /> Duplicar camada
                </button>
                <button
                  className="icon-btn"
                  onClick={() => {
                    if (selectedLayerIds.length >= 2) {
                      mergeSelectedLayers();
                    } else {
                      mergeLayerDown(activeLayerId);
                    }
                  }}
                  title={selectedLayerIds.length >= 2 ? 'Mesclar Camadas Selecionadas (Ctrl+E)' : 'Mesclar para Baixo (Ctrl+E)'}
                >
                  <Layers size={12} /> Mesclar
                </button>
                <button className="icon-btn" onClick={() => deleteSelectedLayers()} title="Apagar Layer(s) Selecionada(s) (Delete)">
                  <Trash2 size={12} /> Excluir camada
                </button>
                {activeLayer && (
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 5,
                      background: 'var(--bg-input)',
                      border: '1px solid var(--studio-line)',
                      borderRadius: 5,
                      padding: '2px 6px'
                    }}
                  >
                    <select
                      value={activeLayer.blendMode || 'source-over'}
                      onChange={(e) =>
                        setLayerBlendMode(activeLayer.id, e.target.value as GlobalCompositeOperation)
                      }
                      className="harmony-input"
                      title="Blend Mode"
                      style={{ width: 78, padding: '1px 4px', height: 20 }}
                    >
                      <option value="source-over">Normal</option>
                      <option value="multiply">Multiply</option>
                      <option value="screen">Screen</option>
                      <option value="overlay">Overlay</option>
                      <option value="darken">Darken</option>
                      <option value="lighten">Lighten</option>
                      <option value="color-dodge">Color Dodge</option>
                      <option value="color-burn">Color Burn</option>
                      <option value="hard-light">Hard Light</option>
                      <option value="soft-light">Soft Light</option>
                      <option value="difference">Difference</option>
                    </select>

                    <label style={{ display: 'flex', alignItems: 'center', gap: 3, color: 'var(--text-muted)' }}>
                      Opac{selectedLayerIds.length > 1 ? `(${selectedLayerIds.length})` : ''}
                      <input
                        type="range"
                        min={0}
                        max={100}
                        value={Math.round(activeLayer.opacity * 100)}
                        onChange={(e) => setSelectedLayersOpacity(Number(e.target.value) / 100)}
                        style={{ width: 48, accentColor: 'var(--accent-blue)' }}
                      />
                    </label>

                    {activeLayer.type === 'drawing' && (
                      <button
                        data-clipping-toolbar-btn="true"
                        className="icon-btn"
                        onClick={() => toggleLayerClippingMask(activeLayer.id)}
                        title={
                          activeLayer.clippingMask
                            ? 'Clipping Mask ATIVO — clique ou aperte Ctrl+Alt+G para desativar'
                            : 'Ativar Clipping Mask na camada abaixo (Ctrl+Alt+G)'
                        }
                        style={
                          activeLayer.clippingMask
                            ? {
                                height: 20,
                                padding: '0 6px',
                                gap: 3,
                                background: 'rgba(244, 63, 94, 0.28)',
                                borderColor: '#f43f5e',
                                color: 'var(--text-main)',
                                fontWeight: 700,
                                fontSize: 10,
                                boxShadow: '0 0 8px rgba(244, 63, 94, 0.35)'
                              }
                            : {
                                height: 20,
                                padding: '0 6px',
                                gap: 3,
                                fontSize: 10,
                                color: 'var(--text-muted)'
                              }
                        }
                      >
                        <svg width="11" height="11" viewBox="0 0 12 12" fill="none">
                          <path
                            d="M3 2v4.5A1.5 1.5 0 0 0 4.5 8H9M9 8l-2-2M9 8l-2 2"
                            stroke="currentColor"
                            strokeWidth="1.5"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                        </svg>
                        <span>{activeLayer.clippingMask ? 'Clip ON' : 'Clip'}</span>
                      </button>
                    )}
                  </div>
                )}
              </TimelinePopover>
            </div>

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
            <div
              style={{
                display: 'flex',
                height: 34,
                width: layerColumnWidth + gridWidth,
                background: 'var(--bg-panel-header)',
                borderTop: '1px solid var(--studio-line)',
                borderBottom: '1px solid var(--studio-line)'
              }}
            >
              <audio ref={audioRef} src={audioTrack.objectUrl} />
              <div
                style={{
                  width: layerColumnWidth,
                  height: 34,
                  flexShrink: 0,
                  position: 'sticky',
                  left: 0,
                  zIndex: 15,
                  background: 'var(--bg-panel-header)',
                  borderRight: '1px solid var(--studio-line)',
                  display: 'flex',
                  alignItems: 'center',
                  padding: '0 8px',
                  gap: 6,
                  fontSize: 11,
                  color: 'var(--tl-ink)'
                }}
              >
                <Volume2 size={13} />
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: 1 }}>
                  {audioTrack.name}
                </span>
                <button
                  className="icon-btn"
                  onClick={() => setAudioTrack(null)}
                  title="Remover Áudio"
                  style={{ height: 18, minWidth: 18 }}
                >
                  ×
                </button>
              </div>
              <div
                style={{
                  position: 'relative',
                  width: gridWidth,
                  height: 34,
                  display: 'flex',
                  alignItems: 'center',
                  overflow: 'hidden'
                }}
              >
                <div
                  style={{
                    width: Math.max(timelineCellWidth, Math.round(audioTrack.duration * fps * timelineCellWidth)),
                    height: 26,
                    display: 'flex',
                    alignItems: 'center',
                    gap: 1,
                    background: 'rgba(56, 189, 248, 0.08)',
                    borderRight: '1px solid rgba(56, 189, 248, 0.4)'
                  }}
                >
                  {audioTrack.peaks.map((pk, idx) => (
                    <div
                      key={idx}
                      style={{
                        flex: 1,
                        height: `${Math.max(8, Math.round(pk * 100))}%`,
                        background: '#38bdf8',
                        borderRadius: 1
                      }}
                    />
                  ))}
                </div>
              </div>
            </div>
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
