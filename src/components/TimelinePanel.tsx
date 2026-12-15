import { useStudio } from '../store/illustration';
import { useLayoutStore } from '../store/panelLayout';
import { LayerAdjustments } from './LayerAdjustments';
import { useLayerDrag } from './useLayerDrag';
import { LayerThumbnail, usePanelLayers } from './LayerThumbnail';
import './TimelinePanel.css';
import { TimelineRuler, RULER_HEIGHT } from './timeline/TimelineRuler';
import { visibleCelBlocks, mapExposureCells } from './timeline/exposures';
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
  Eye,
  EyeOff,
  Lock,
  Unlock,
  Pin,
  Volume2,
  CopyPlus,
  Eraser,
  ChevronDown,
  ChevronRight,
  ZoomIn,
  ZoomOut,
  Flag,
  Video
} from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { useHarmonyStore } from '../store/useHarmonyStore';
import { resolveEffectiveStrokes } from '../store/storeHelpers';
import { preloadFrameImages } from '../utils/canvasRenderer';
import { CAMERA_EFFECT_PRESETS } from '../utils/cameraUtils';
import { PoseTag } from '../types/harmony';
import { CelHoverPreview, SafeNumInput, TAG_COLORS, formatTimecode } from './timeline/TimelineHelpers';

function TimelinePopover({ label, children }: { label: string; children: React.ReactNode }) {
  const id = React.useId();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const trigger = triggerRef.current;
    const panel = panelRef.current;
    if (!trigger || !panel) return;
    const position = () => {
      if (!panel.matches(':popover-open')) return;
      const rect = trigger.getBoundingClientRect();
      const gap = 4;
      const above = rect.top - gap - panel.offsetHeight;
      const top = above >= gap ? above : Math.min(rect.bottom + gap, window.innerHeight - panel.offsetHeight - gap);
      panel.style.top = Math.max(gap, top) + 'px';
      panel.style.left = Math.max(gap, Math.min(rect.left, window.innerWidth - panel.offsetWidth - gap)) + 'px';
    };
    const observer = new ResizeObserver(position);
    observer.observe(panel);
    panel.addEventListener('toggle', position);
    window.addEventListener('resize', position);
    window.addEventListener('scroll', position, true);
    return () => {
      observer.disconnect();
      panel.removeEventListener('toggle', position);
      window.removeEventListener('resize', position);
      window.removeEventListener('scroll', position, true);
    };
  }, []);
  return (
    <>
      <button ref={triggerRef} className="icon-btn" {...{ popovertarget: id }}>
        {label}<ChevronDown size={12} />
      </button>
      <div ref={panelRef} id={id} {...{ popover: 'auto' }} className="timeline-popover" onClick={(event) => {
        if ((event.target as Element).closest('button')) event.currentTarget.hidePopover();
      }}>
        {children}
      </div>
    </>
  );
}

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
  const [frameMenu, setFrameMenu] = useState<{ x: number; y: number; layerId: string; frame: number } | null>(null);
  const [adjustId, setAdjustId] = useState<string | null>(null);
  function createAdjustment() {
    const id = useHarmonyStore.getState().addAdjustmentLayer();
    if (id) setAdjustId(id);
  }
  const [layerMenu, setLayerMenu] = useState<{ x: number; y: number; layerId: string } | null>(null);
  const frameMenuRef = useRef<HTMLDivElement>(null);
  const layerMenuRef = useRef<HTMLDivElement>(null);
  const timelineRootRef = useRef<HTMLDivElement>(null);

  // Interactive ruler scrubbing, onion handle dragging, play range handles, and cel exposure resizing/moving
  const [isScrubbing, setIsScrubbing] = useState(false);
  const [draggingOnion, setDraggingOnion] = useState<'prev' | 'next' | null>(null);
  const [draggingPlayRange, setDraggingPlayRange] = useState<'start' | 'end' | null>(null);
  const [resizingCel, setResizingCel] = useState<{ layerId: string; startFrame: number; x: number; y: number } | null>(null);
  const [movingCel, setMovingCel] = useState<{
    layerId: string;
    fromFrame: number;
    startX: number;
    dragged: boolean;
    isCamKey?: boolean;
  } | null>(null);
  const [hoverPreview, setHoverPreview] = useState<{ x: number; y: number; layerId: string; frame: number } | null>(null);
  const { selRange, setSelRange, hoveredCell, setHoveredCell, timelineFocus, setTimelineFocus } =
    useTimelineSelection(hidden, setHoverPreview);

  const rulerRef = useRef<HTMLDivElement>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const scrubTimeoutRef = useRef<number | null>(null);
  const prevPlayFrameRef = useRef<number>(1);
  // Horizontal window virtualization: renders ONLY visible frame columns + 12-frame overscan (10x-15x fewer DOM nodes!)
  const [visRange, setVisRange] = useState<{ start: number; end: number }>({ start: 1, end: 80 });
  const scrollRafRef = useRef<number | null>(null);

  const layers = usePanelLayers('timeline');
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
    playStart,
    playEnd,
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
    setCurrentFrame,
    nextFrame,
    prevFrame,
    setFps,
    setTotalFrames,
    setPlayRange,
    togglePlay,
    setIsPlaying,
    toggleLoop,
    toggleOnionSkin,
    setOnionRange,
    addLayer,
    addFolderLayer,
    addCameraLayer,
    setCameraKeyframe,
    deleteCameraKeyframe,
    moveCameraKeyframe,
    duplicateLayer,
    mergeLayerDown,
    mergeSelectedLayers,
    deleteSelectedLayers,
    setActiveLayer,
    toggleSelectLayer,
    toggleLayerAlphaLock,
    toggleLayerClippingMask,
    renameLayer,
    setLayerBlendMode,
    toggleLayerVisibility,
    toggleLayerLock,
    toggleLayerSolo,
    toggleLayerHold,
    toggleFolderCollapse,
    setSelectedLayersOpacity,
    pushUndoSnapshot,
    setCelDuration,
    moveCelFrame,
    substituteCel,
    setFrameTag,
    setTimelineMarker,
    setTimelineCellWidth,
    reverseFrameRange,
    deleteFrameRange,
    moveFrameRange,
    setAudioTrack,
    duplicateFrameToNext,
    insertFrameAfterCurrent,
    copyCurrentFrame,
    pasteToCurrentFrame,
    reduceExposureShiftF5,
    clearCurrentFrame
  } = useHarmonyStore.getState();

  const activeLayer = layers.find((l) => l.id === activeLayerId);

  // Audio scrub snippet (plays 75ms slice when scrubbing the playhead)
  const triggerAudioScrub = useCallback(
    (frame: number) => {
      const audio = audioRef.current;
      if (!audio || !audioTrack || isPlaying) return;
      const t = Math.max(0, (frame - 1) / fps);
      if (t >= audioTrack.duration) return;
      audio.currentTime = t;
      audio.play().catch(() => {});
      if (scrubTimeoutRef.current) window.clearTimeout(scrubTimeoutRef.current);
      scrubTimeoutRef.current = window.setTimeout(() => {
        audio.pause();
      }, 75);
    },
    [audioTrack, isPlaying, fps]
  );

  // Cleanup audio scrub timer on unmount
  useEffect(() => {
    return () => {
      if (scrubTimeoutRef.current) window.clearTimeout(scrubTimeoutRef.current);
    };
  }, []);

  // Sync Audio Track with Timeline Play / Pause AND resync on Loop wrap!
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio || !audioTrack) return;
    if (isPlaying) {
      // Cancel any pending 75ms scrub pause timer so playback audio is never muted!
      if (scrubTimeoutRef.current) {
        window.clearTimeout(scrubTimeoutRef.current);
        scrubTimeoutRef.current = null;
      }
      const targetSec = Math.max(0, (currentFrame - 1) / fps);
      if (targetSec < audioTrack.duration) {
        audio.currentTime = targetSec;
        audio.play().catch(() => {});
      } else {
        audio.pause();
      }
      prevPlayFrameRef.current = currentFrame;
    } else {
      audio.pause();
    }
  }, [isPlaying, audioTrack, fps]);

  // Resync audio whenever playback loops back, seeks, or drifts > 80ms from video frames
  useEffect(() => {
    if (!isPlaying) return;
    const audio = audioRef.current;
    if (audio && audioTrack) {
      const targetSec = Math.max(0, (currentFrame - 1) / fps);
      const jumped = currentFrame < prevPlayFrameRef.current || Math.abs(currentFrame - prevPlayFrameRef.current) > 2;
      const drifted = targetSec < audioTrack.duration && Math.abs(audio.currentTime - targetSec) > 0.08;
      if (jumped || drifted) {
        if (targetSec < audioTrack.duration) {
          audio.currentTime = targetSec;
          if (audio.paused) audio.play().catch(() => {});
        } else {
          audio.pause();
        }
      }
    }
    prevPlayFrameRef.current = currentFrame;
  }, [currentFrame, isPlaying, audioTrack, fps]);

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

  // Close right-click frame menu on click-outside or Escape
  useEffect(() => {
    if (!frameMenu) return;
    const onDown = (e: PointerEvent) => {
      if (frameMenuRef.current && !frameMenuRef.current.contains(e.target as Node)) {
        setFrameMenu(null);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setFrameMenu(null);
    };
    window.addEventListener('pointerdown', onDown, { capture: true });
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('pointerdown', onDown, { capture: true });
      window.removeEventListener('keydown', onKey);
    };
  }, [frameMenu]);

  // High-precision VSync-synced playback loop (requestAnimationFrame + drift clamp — eliminates setInterval stutter!)
  useEffect(() => {
    if (!isPlaying) return;
    const initState = useHarmonyStore.getState();
    preloadFrameImages(initState.layers, initState.playStart, initState.playEnd).catch(() => {});

    const frameMs = 1000 / Math.max(1, fps);
    let lastTime = performance.now();
    let acc = 0;
    let rafId = 0;

    const tick = (now: number) => {
      const dt = Math.min(frameMs * 6, Math.max(0, now - lastTime));
      lastTime = now;
      acc += dt;

      if (acc >= frameMs) {
        const steps = Math.max(1, Math.min(4, Math.floor(acc / frameMs)));
        acc -= steps * frameMs;
        const state = useHarmonyStore.getState();
        if (!state.isPlaying) return;
        const span = Math.max(1, state.playEnd - state.playStart + 1);
        let nextF = state.currentFrame + steps;
        if (nextF > state.playEnd) {
          if (!state.loopPlayback) {
            state.setCurrentFrame(state.playEnd);
            setIsPlaying(false);
            return;
          }
          nextF = state.playStart + ((nextF - state.playStart) % span);
        }
        state.setCurrentFrame(nextF);
      }
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [isPlaying, fps, setIsPlaying]);

  // Global mouse move/up for Scrubbing, Onion Handles, and Cel Resize/Move
  const frameFromClientX = useCallback(
    (clientX: number) => {
      const el = rulerRef.current;
      if (!el) return currentFrame;
      const rect = el.getBoundingClientRect();
      const relX = clientX - rect.left;
      return Math.max(1, Math.min(totalFrames, Math.floor(relX / timelineCellWidth) + 1));
    },
    [currentFrame, totalFrames, timelineCellWidth]
  );

  useEffect(() => {
    const onPointerMove = (e: PointerEvent) => {
      if (isScrubbing) {
        const f = frameFromClientX(e.clientX);
        if (f !== currentFrame) {
          setCurrentFrame(f);
          triggerAudioScrub(f);
        }
      } else if (draggingOnion === 'prev') {
        const f = frameFromClientX(e.clientX);
        const nextPrev = Math.max(0, Math.min(8, currentFrame - f));
        setOnionRange(nextPrev, onionNext);
      } else if (draggingOnion === 'next') {
        const f = frameFromClientX(e.clientX);
        const nextNext = Math.max(0, Math.min(8, f - currentFrame));
        setOnionRange(onionPrev, nextNext);
      } else if (draggingPlayRange === 'start') {
        const f = frameFromClientX(e.clientX);
        setPlayRange(Math.min(f, playEnd), playEnd);
      } else if (draggingPlayRange === 'end') {
        const f = frameFromClientX(e.clientX);
        setPlayRange(playStart, Math.max(f, playStart));
      } else if (resizingCel) {
        const f = frameFromClientX(e.clientX);
        const newDur = Math.max(1, f - resizingCel.startFrame + 1);
        setResizingCel({ ...resizingCel, x: e.clientX });
        setCelDuration(resizingCel.layerId, resizingCel.startFrame, newDur);
      } else if (movingCel && !movingCel.dragged) {
        if (Math.abs(e.clientX - movingCel.startX) >= 5) {
          setMovingCel((prev) => (prev ? { ...prev, dragged: true } : null));
        }
      }
    };

    const onPointerUp = (e: PointerEvent) => {
      if (movingCel) {
        // Only move Cel if user genuinely dragged >= 5px (single-clicking the tail of a stretched Cel NEVER teleports it!)
        if (movingCel.dragged) {
          const deltaFrames = Math.round((e.clientX - movingCel.startX) / timelineCellWidth);
          const targetF = Math.max(1, Math.min(totalFrames, movingCel.fromFrame + deltaFrames));
          if (targetF !== movingCel.fromFrame) {
            if (movingCel.isCamKey) {
              moveCameraKeyframe(movingCel.layerId, movingCel.fromFrame, targetF);
              setCurrentFrame(targetF);
            } else {
              moveCelFrame(movingCel.layerId, movingCel.fromFrame, targetF);
            }
          }
        }
        setMovingCel(null);
      }
      setIsScrubbing(false);
      setDraggingOnion(null);
      setDraggingPlayRange(null);
      setResizingCel(null);
    };

    if (isScrubbing || draggingOnion || draggingPlayRange || resizingCel || movingCel) {
      window.addEventListener('pointermove', onPointerMove);
      window.addEventListener('pointerup', onPointerUp);
      window.addEventListener('pointercancel', onPointerUp);
      return () => {
        window.removeEventListener('pointermove', onPointerMove);
        window.removeEventListener('pointerup', onPointerUp);
        window.removeEventListener('pointercancel', onPointerUp);
      };
    }
  }, [
    isScrubbing,
    draggingOnion,
    draggingPlayRange,
    resizingCel,
    movingCel,
    currentFrame,
    playStart,
    playEnd,
    onionPrev,
    onionNext,
    frameFromClientX,
    setCurrentFrame,
    triggerAudioScrub,
    setOnionRange,
    setPlayRange,
    setCelDuration,
    moveCelFrame
  ]);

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
      if (layerMenuRef.current && !layerMenuRef.current.contains(e.target as Node)) {
        setLayerMenu(null);
      }
    };
    const onDocKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLayerMenu(null);
    };
    window.addEventListener('pointerdown', onDocPointerDown);
    window.addEventListener('keydown', onDocKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onDocPointerDown);
      window.removeEventListener('keydown', onDocKeyDown);
    };
  }, []);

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
    return layers.map((layer, origIndex) => ({layer, origIndex})).filter(({layer}) => !layer.parentId || !collapsed.has(layer.parentId));
  }, [layers]);

  const visStart = Math.max(1, Math.min(totalFrames, visRange.start));
  const visEnd = Math.max(visStart, Math.min(totalFrames, visRange.end));
  const visibleFrames = Array.from({ length: visEnd - visStart + 1 }, (_, i) => visStart + i);
  const leftSpacerPx = (visStart - 1) * timelineCellWidth;
  const gridWidth = totalFrames * timelineCellWidth;

  // Existing drawn frames on the menu layer (for Drawing Substitution)
  const menuLayer = frameMenu ? layers.find((l) => l.id === frameMenu.layerId) : null;
  const canSplit = frameMenu && menuLayer?.type === 'drawing' && !menuLayer.locked &&
    menuLayer.frames[frameMenu.frame] === undefined && resolveEffectiveStrokes(menuLayer, frameMenu.frame).length > 0;
  const dragDuration = resizingCel
    ? layers.find(l => l.id === resizingCel.layerId)?.celDurations?.[resizingCel.startFrame] || 1
    : 0;
  const availableCels = menuLayer
    ? Object.entries(menuLayer.frames)
        .filter(([, strokes]) => strokes && strokes.length > 0)
        .map(([k]) => Number(k))
        .sort((a, b) => a - b)
    : [];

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
              frameFromClientX={frameFromClientX}
              setCurrentFrame={setCurrentFrame}
              triggerAudioScrub={triggerAudioScrub}
              setHoverPreview={setHoverPreview}
              setIsScrubbing={setIsScrubbing}
              setDraggingPlayRange={setDraggingPlayRange}
              setDraggingOnion={setDraggingOnion}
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
          {hidden ? <div style={{height: Math.max(0, Math.min(rowWindow.end, visibleRows.length) - rowWindow.first) * 26}} /> : visibleRows.slice(rowWindow.first, rowWindow.end).map(({layer, origIndex}) => {
            const isActive = layer.id === activeLayerId;
            const isSelected = selectedLayerIds.includes(layer.id);
            const isChild = Boolean(layer.parentId);
            const isClipped = layer.type === 'drawing' && Boolean(layer.clippingMask);
            let clipBaseLayer: (typeof layers)[number] | null = null;
            if (isClipped && origIndex >= 0) {
              for (let k = origIndex + 1; k < layers.length; k++) {
                if (layers[k].type !== 'drawing') continue;
                if (!layers[k].clippingMask) {
                  clipBaseLayer = layers[k];
                  break;
                }
              }
            }
            let isClipBase = false;
            if (layer.type === 'drawing' && !layer.clippingMask && origIndex > 0) {
              for (let k = origIndex - 1; k >= 0; k--) {
                if (layers[k].type !== 'drawing') continue;
                isClipBase = Boolean(layers[k].clippingMask);
                break;
              }
            }

            const celBlocks = visibleCelBlocks(layer, visStart, visEnd, totalFrames);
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
                {/* Sticky Left Layer Info Cell */}
                <div
                  className="timeline-layer-label"
                  data-current={isActive}
                  data-visible={layer.visible}
                  data-layer-row={layer.id}
                  data-layer-name={layer.name}
                  data-clipping={layer.clippingMask ? 'true' : 'false'}
                  data-move-layer={layer.id} data-child={!!layer.parentId}
                  onPointerDown={beginMove}
                  onClick={(e) => {
                    setLayerMenu(null);
                    setFrameMenu(null);
                    setTimelineFocus('layers');
                    toggleSelectLayer(layer.id, e.ctrlKey || e.metaKey, e.shiftKey);
                  }}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setFrameMenu(null);
                    setTimelineFocus('layers');
                    if (!selectedLayerIds.includes(layer.id)) {
                      setActiveLayer(layer.id);
                    }
                    setLayerMenu({ x: e.clientX, y: e.clientY, layerId: layer.id });
                  }}
                  title={
                    isClipped
                      ? clipBaseLayer
                        ? `Clipping Mask ATIVO → recortado em "${clipBaseLayer.name}" (Ctrl+Alt+G para desativar)`
                        : 'Clipping Mask ATIVO, mas sem camada de desenho abaixo!'
                      : isClipBase
                      ? 'Camada base de Clipping Mask • Botão direito: opções • Arraste para reordenar'
                      : 'Arraste para reordenar · Botão direito para mais opções'
                  }
                  style={{
                    width: layerColumnWidth,
                    height: 26,
                    flexShrink: 0,
                    position: 'sticky',
                    left: 0,
                    zIndex: 15,
                    display: 'flex',
                    alignItems: 'center',
                    padding: `0 6px 0 ${(isChild ? 20 : 6) + (isClipped ? 4 : 0)}px`,
                    gap: 4,
                    backgroundColor: isActive ? 'var(--tl-active)' : isSelected ? 'var(--tl-selected)' : 'var(--bg-panel-header)',
                    backgroundImage: isClipped ? 'linear-gradient(90deg, #f43f5e42, transparent 52%)' : undefined,
                    boxShadow: isClipped
                      ? clipBaseLayer
                        ? 'inset 4px 0 0 #f43f5e'
                        : 'inset 4px 0 0 #f59e0b'
                      : undefined,
                    borderRight: '1px solid var(--studio-line)',
                    cursor: 'grab'
                  }}
                >
                  {layer.type === 'folder' && (
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleFolderCollapse(layer.id);
                      }}
                      style={{ background: 'none', border: 'none', color: 'var(--text-main)', cursor: 'pointer', padding: 0 }}
                    >
                      {layer.collapsed ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
                    </button>
                  )}

                  {!compact && (
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleLayerVisibility(layer.id);
                      }}
                      style={{ background: 'none', border: 'none', color: layer.visible ? 'var(--text-main)' : 'var(--text-muted)', cursor: 'pointer' }}
                      aria-label={layer.visible ? `Ocultar ${layer.name}` : `Mostrar ${layer.name}`}
                      title="Visibilidade"
                    >
                      {layer.visible ? <Eye size={12} /> : <EyeOff size={12} />}
                    </button>
                  )}
                  {layer.type === 'camera' && (
                    <>
                      <Video size={12} color="#38bdf8" style={{ flexShrink: 0 }} />
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleLayerLock(layer.id);
                        }}
                        style={{ background: 'none', border: 'none', color: layer.locked ? '#f59e0b' : 'var(--text-muted)', cursor: 'pointer' }}
                        title="Bloquear Câmera"
                      >
                        {layer.locked ? <Lock size={11} /> : <Unlock size={11} />}
                      </button>
                    </>
                  )}

                  {!compact && isClipped && (
                    <span
                      style={{
                        color: clipBaseLayer ? '#fb7185' : '#fbbf24',
                        fontSize: 11,
                        fontWeight: 800,
                        lineHeight: 1,
                        flexShrink: 0,
                        marginLeft: 1
                      }}
                      title={clipBaseLayer ? `Recortado em "${clipBaseLayer.name}"` : 'Sem camada base abaixo'}
                    >
                      ⤵
                    </span>
                  )}

                  <span
                    style={{
                      width: 7,
                      height: 7,
                      borderRadius: 2,
                      background: layer.tagColor,
                      flexShrink: 0
                    }}
                  />

                  {!compact && layer.type === 'drawing' && (
                    <span title={layer.adjustment ? 'Camada de ajuste · Duplo clique para editar' : layer.locked ? layer.name : 'Duplo clique para ajustar a camada'}
                      onDoubleClick={() => { if (!layer.locked) setAdjustId(layer.id); }}>
                      <LayerThumbnail layer={layer} />
                    </span>
                  )}
                  {editingLayerId === layer.id ? (
                    <input
                      autoFocus
                      className="harmony-input"
                      value={editingName}
                      onClick={(e) => e.stopPropagation()}
                      onChange={(e) => setEditingName(e.target.value)}
                      onBlur={() => {
                        if (editingName.trim()) renameLayer(layer.id, editingName.trim());
                        setEditingLayerId(null);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          if (editingName.trim()) renameLayer(layer.id, editingName.trim());
                          setEditingLayerId(null);
                        } else if (e.key === 'Escape') {
                          setEditingLayerId(null);
                        }
                      }}
                      style={{ flex: 1, minWidth: 0, height: 20, fontSize: 11 }}
                    />
                  ) : (
                    <>
                      <span
                        onDoubleClick={(e) => {
                          e.stopPropagation();
                          if (layer.adjustment && !layer.locked && !e.altKey) {
                            setAdjustId(layer.id);
                            return;
                          }
                          setEditingLayerId(layer.id);
                          setEditingName(layer.name);
                        }}
                        title={compact ? layer.name : layer.adjustment ? 'Duplo clique para editar o ajuste · Alt + duplo clique para renomear' : isClipBase ? 'Camada base de Clipping Mask • Duplo-clique para renomear' : 'Duplo-clique para renomear'}
                        style={{
                          fontSize: 11,
                          color: 'var(--text-main)',
                          fontWeight: isActive ? 700 : isClipped ? 600 : 400,
                          textDecoration: isClipBase ? 'underline' : undefined,
                          textDecorationStyle: isClipBase ? 'dashed' : undefined,
                          textDecorationColor: isClipBase ? '#fb7185' : undefined,
                          textUnderlineOffset: isClipBase ? 2 : undefined,
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                          flex: 1
                        }}
                      >
                        {layer.type === 'folder' ? `📁 ${layer.name}` : layer.name}
                      </span>
                      {isClipped && (
                        <span
                          data-clipping-badge="true"
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleLayerClippingMask(layer.id);
                          }}
                          title={
                            clipBaseLayer
                              ? `Clipping Mask ativo em "${clipBaseLayer.name}" — clique para desativar`
                              : 'Sem camada de desenho abaixo — clique para desativar'
                          }
                          style={{
                            fontSize: 8.5,
                            fontWeight: 800,
                            letterSpacing: '0.03em',
                            padding: '1px 4px',
                            borderRadius: 3,
                            background: clipBaseLayer ? 'rgba(244, 63, 94, 0.30)' : 'rgba(245, 158, 11, 0.28)',
                            border: `1px solid ${clipBaseLayer ? '#f43f5e' : '#f59e0b'}`,
                            color: 'var(--text-main)',
                            flexShrink: 0,
                            cursor: 'pointer',
                            lineHeight: '11px'
                          }}
                        >
                          {compact ? (clipBaseLayer ? '↳' : '!') : (clipBaseLayer ? 'CLIP' : 'SEM BASE')}
                        </span>
                      )}
                    </>
                  )}
                  {layer.type !== 'folder' && layer.type !== 'camera' && (
                    <>
                      <button
                        className="track-toggle"
                        aria-pressed={Boolean(layer.solo)}
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleLayerSolo(layer.id);
                        }}
                        style={{
                          background: layer.solo ? '#eab308' : 'transparent',
                          border: `1px solid ${layer.solo ? '#facc15' : 'var(--studio-line)'}`,
                          borderRadius: 2,
                          color: layer.solo ? '#111' : 'var(--text-muted)',
                          fontSize: 9,
                          fontWeight: 800,
                          width: 15,
                          height: 15,
                          cursor: 'pointer',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center'
                        }}
                        title="Solo (Isolar esta layer)"
                      >
                        S
                      </button>
                      {!compact && (
                        <>
                          <button
                            aria-pressed={Boolean(layer.locked)}
                            onClick={(e) => {
                              e.stopPropagation();
                              toggleLayerLock(layer.id);
                            }}
                            style={{ background: 'none', border: 'none', color: layer.locked ? '#f59e0b' : 'var(--text-muted)', cursor: 'pointer' }}
                            title="Bloquear Layer"
                          >
                            {layer.locked ? <Lock size={11} /> : <Unlock size={11} />}
                          </button>
                          <button
                            aria-pressed={Boolean(layer.alphaLock)}
                            onClick={(e) => {
                              e.stopPropagation();
                              toggleLayerAlphaLock(layer.id);
                            }}
                            style={{
                              background: layer.alphaLock ? 'rgba(56, 189, 248, 0.22)' : 'transparent',
                              border: `1px solid ${layer.alphaLock ? '#38bdf8' : 'var(--studio-line)'}`,
                              borderRadius: 2,
                              width: 15,
                              height: 15,
                              padding: 0,
                              cursor: 'pointer',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              flexShrink: 0
                            }}
                            title={layer.alphaLock ? 'Bloquear Pixels Transparentes: ATIVO' : 'Bloquear Pixels Transparentes (Alpha Lock)'}
                          >
                            <svg width="9" height="9" viewBox="0 0 8 8">
                              <rect x="0" y="0" width="4" height="4" fill={layer.alphaLock ? '#38bdf8' : 'var(--text-muted)'} />
                              <rect x="4" y="4" width="4" height="4" fill={layer.alphaLock ? '#38bdf8' : 'var(--text-muted)'} />
                              <rect x="4" y="0" width="4" height="4" fill={layer.alphaLock ? '#0f172a' : '#333'} />
                              <rect x="0" y="4" width="4" height="4" fill={layer.alphaLock ? '#0f172a' : '#333'} />
                            </svg>
                          </button>
                          <button
                            aria-pressed={Boolean(isClipped)}
                            onClick={(e) => {
                              e.stopPropagation();
                              toggleLayerClippingMask(layer.id);
                            }}
                            style={{
                              background: isClipped ? '#f43f5e' : 'transparent',
                              border: `1px solid ${isClipped ? '#fda4af' : 'var(--studio-line)'}`,
                              borderRadius: 2,
                              width: 15,
                              height: 15,
                              padding: 0,
                              cursor: 'pointer',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              color: isClipped ? '#fff' : 'var(--text-muted)',
                              boxShadow: isClipped ? '0 0 6px rgba(244, 63, 94, 0.65)' : undefined,
                              flexShrink: 0
                            }}
                            title={
                              isClipped
                                ? clipBaseLayer
                                  ? `Clipping Mask ATIVO → recortado em "${clipBaseLayer.name}" (Ctrl+Alt+G)`
                                  : 'Clipping Mask ATIVO (sem camada base abaixo)'
                                : 'Ativar Clipping Mask na camada abaixo (Ctrl+Alt+G)'
                            }
                          >
                            <svg width="10" height="10" viewBox="0 0 12 12" fill="none">
                              <path
                                d="M2.5 2v4.5A1.5 1.5 0 0 0 4 8h5M9 8L6.8 5.8M9 8l-2.2 2.2"
                                stroke="currentColor"
                                strokeWidth="1.6"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                              />
                            </svg>
                          </button>
                        </>
                      )}
                      <button
                        className="track-toggle"
                        aria-pressed={Boolean(layer.holdFrames)}
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleLayerHold(layer.id);
                        }}
                        style={{
                          background: 'none',
                          border: 'none',
                          color: layer.holdFrames ? 'var(--signal)' : 'var(--text-muted)',
                          cursor: 'pointer'
                        }}
                        title={layer.holdFrames ? 'Hold Exposure ON' : 'Hold Exposure OFF'}
                      >
                        <Pin size={11} />
                      </button>
                    </>
                  )}

                </div>

                {/* Right Frames Track for this Layer */}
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
                  {mapExposureCells(layer, visibleFrames, celBlocks, (f, hasHeldDrawing) => {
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
                              setMovingCel({
                                layerId: layer.id,
                                fromFrame: f,
                                startX: e.clientX,
                                dragged: false,
                                isCamKey: true
                              });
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
                              setMovingCel({ layerId: layer.id, fromFrame: cel.start, startX: e.clientX, dragged: false });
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
                              pushUndoSnapshot();
                              setResizingCel({ layerId: layer.id, startFrame: cel.start, x: e.clientX, y: e.currentTarget.getBoundingClientRect().top });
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
      {/* Pro Frame Right-Click Context Menu */}
      {frameMenu && (
        <div
          ref={frameMenuRef}
          className="dropdown-menu"
          style={{
            position: 'fixed',
            left: Math.min(frameMenu.x, window.innerWidth - 220),
            top: Math.min(frameMenu.y, window.innerHeight - 320),
            zIndex: 1200,
            minWidth: 210
          }}
        >
          <button className="dropdown-item" onClick={() => { copyCurrentFrame(); setFrameMenu(null); }}>
            <span>Copiar Frame</span><span style={{ color: 'var(--text-muted)' }}>Ctrl+C</span>
          </button>
          <button className="dropdown-item" onClick={() => { pasteToCurrentFrame(); setFrameMenu(null); }}>
            <span>Colar Frame</span><span style={{ color: 'var(--text-muted)' }}>Ctrl+V</span>
          </button>
          <div className="dropdown-sep" />
          <button className="dropdown-item" onClick={() => { insertFrameAfterCurrent(); setFrameMenu(null); }}>
            <span>Inserir Frame (+ Frame)</span>
          </button>
          <button className="dropdown-item" onClick={() => { duplicateFrameToNext(); setFrameMenu(null); }}>
            <span>Duplicar para Próximo</span><span style={{ color: 'var(--text-muted)' }}>F6</span>
          </button>

          {canSplit && (
            <button className="dropdown-item" onClick={() => {
              useHarmonyStore.getState().splitExposure(frameMenu.layerId, frameMenu.frame);
              setFrameMenu(null);
            }}>Dividir exposição neste quadro</button>
          )}

          {/* Batch operations when a multi-frame range is selected */}
          {selRange && selRange.layerId === frameMenu.layerId && selRange.start !== selRange.end && (
            <>
              <div className="dropdown-sep" />
              <button
                className="dropdown-item"
                onClick={() => {
                  moveFrameRange(selRange.layerId, selRange.start, selRange.end, 1);
                  if (selRange.end + 1 <= totalFrames) {
                    setSelRange({ ...selRange, start: selRange.start + 1, end: selRange.end + 1 });
                  }
                  setFrameMenu(null);
                }}
              >
                <span>Mover Seleção (+1 frame)</span>
              </button>
              <button
                className="dropdown-item"
                onClick={() => {
                  reverseFrameRange(selRange.layerId, selRange.start, selRange.end);
                  setFrameMenu(null);
                }}
              >
                <span>Inverter Ordem (Reverse)</span>
              </button>
              <button
                className="dropdown-item"
                onClick={() => {
                  deleteFrameRange(selRange.layerId, selRange.start, selRange.end);
                  setSelRange(null);
                  setFrameMenu(null);
                }}
              >
                <span>Apagar Frames Selecionados</span>
              </button>
            </>
          )}

          <div className="dropdown-sep" />
          <div style={{ padding: '2px 12px', fontSize: 10, color: 'var(--text-muted)' }}>ETIQUETA DE POSE</div>
          <div style={{ display: 'flex', gap: 4, padding: '4px 10px' }}>
            <button
              className="icon-btn"
              style={{ flex: 1, background: '#3b82f6', color: '#fff', fontSize: 10 }}
              onClick={() => { setFrameTag(frameMenu.layerId, frameMenu.frame, 'key'); setFrameMenu(null); }}
            >
              Key
            </button>
            <button
              className="icon-btn"
              style={{ flex: 1, background: '#f59e0b', color: '#111', fontSize: 10 }}
              onClick={() => { setFrameTag(frameMenu.layerId, frameMenu.frame, 'breakdown'); setFrameMenu(null); }}
            >
              Brk
            </button>
            <button
              className="icon-btn"
              style={{ flex: 1, background: 'var(--accent-gradient)', color: 'var(--bg-app)', fontSize: 10 }}
              onClick={() => { setFrameTag(frameMenu.layerId, frameMenu.frame, 'inbetween'); setFrameMenu(null); }}
            >
              Inb
            </button>
            <button
              className="icon-btn"
              style={{ fontSize: 10 }}
              onClick={() => { setFrameTag(frameMenu.layerId, frameMenu.frame, null); setFrameMenu(null); }}
              title="Limpar Etiqueta"
            >
              ×
            </button>
          </div>

          {availableCels.length > 0 && (
            <>
              <div className="dropdown-sep" />
              <div style={{ padding: '2px 12px', fontSize: 10, color: 'var(--text-muted)' }}>REUTILIZAR CEL (SUBSTITUTION)</div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, padding: '4px 10px', maxHeight: 88, overflowY: 'auto' }}>
                {availableCels.map((srcF) => (
                  <button
                    key={srcF}
                    className="icon-btn"
                    style={{ fontSize: 10, height: 20, background: 'var(--studio-line)' }}
                    onClick={() => {
                      substituteCel(frameMenu.layerId, frameMenu.frame, srcF);
                      setFrameMenu(null);
                    }}
                  >
                    Cel F{srcF}
                  </button>
                ))}
              </div>
            </>
          )}

          <div className="dropdown-sep" />
          <button className="dropdown-item" onClick={() => { clearCurrentFrame(); setFrameMenu(null); }}>
            <span>Limpar Frame</span>
          </button>
          <button className="dropdown-item" onClick={() => { reduceExposureShiftF5(); setFrameMenu(null); }}>
            <span>Remover Frame</span><span style={{ color: 'var(--text-muted)' }}>Shift+F5</span>
          </button>
        </div>
      )}

      {/* Right-Click Layer Context Menu (Merge Selected Ctrl+E, Clipping Mask Ctrl+Alt+G, etc.) */}
      {adjustId && <LayerAdjustments key={adjustId} id={adjustId} close={() => setAdjustId(null)} />}
      {layerMenu && (() => {
        const targetLayer = layers.find((l) => l.id === layerMenu.layerId);
        if (!targetLayer) return null;
        const selectedDrawingLayers = layers.filter(
          (l) => selectedLayerIds.includes(l.id) && l.type === 'drawing' && !l.locked
        );
        const canMergeSelected = selectedDrawingLayers.length >= 2;
        const targetIdx = layers.findIndex((l) => l.id === targetLayer.id);
        const belowLayer = targetIdx >= 0 && targetIdx < layers.length - 1 ? layers[targetIdx + 1] : null;
        const canMergeDown =
          targetLayer.type === 'drawing' &&
          !targetLayer.locked &&
          belowLayer !== null &&
          belowLayer.type === 'drawing' &&
          !belowLayer.locked;

        const menuLeft = Math.max(8, Math.min(layerMenu.x, window.innerWidth - 265));
        const menuTop = Math.max(8, Math.min(layerMenu.y, window.innerHeight - 330));

        return (
          <div
            ref={layerMenuRef}
            data-layer-context-menu="true"
            className="dropdown-menu"
            style={{ position: 'fixed', left: menuLeft, top: menuTop, minWidth: 252, maxHeight: 'calc(100vh - 16px)', overflowY: 'auto', zIndex: 1600 }}
          >
            {targetLayer.type === 'drawing' && (
              <button className="dropdown-item" disabled={targetLayer.locked} onClick={() => {
                setLayerMenu(null);
                setAdjustId(targetLayer.id);
              }}>{targetLayer.adjustment ? 'Editar ajuste…' : 'Ajustes da camada…'}</button>
            )}
            {canMergeSelected && (
              <button
                className="dropdown-item"
                onClick={() => {
                  mergeSelectedLayers();
                  setLayerMenu(null);
                }}
                style={{ fontWeight: 600, color: 'var(--tl-ink)' }}
              >
                <span>Mesclar Camadas Selecionadas ({selectedDrawingLayers.length})</span>
                <span style={{ color: 'var(--text-muted)' }}>Ctrl+E</span>
              </button>
            )}
            {!canMergeSelected && canMergeDown && (
              <button
                className="dropdown-item"
                onClick={() => {
                  mergeLayerDown(targetLayer.id);
                  setLayerMenu(null);
                }}
              >
                <span>Mesclar com Camada Abaixo</span>
                <span style={{ color: 'var(--text-muted)' }}>Ctrl+E</span>
              </button>
            )}
            {targetLayer.type === 'drawing' && (
              <>
                <button
                  className="dropdown-item"
                  onClick={() => {
                    toggleLayerClippingMask(targetLayer.id);
                    setLayerMenu(null);
                  }}
                >
                  <span>{targetLayer.clippingMask ? '✓ ' : ''}Clipping Mask (Recorte)</span>
                  <span style={{ color: 'var(--text-muted)' }}>Ctrl+Alt+G</span>
                </button>
                <button
                  className="dropdown-item"
                  onClick={() => {
                    toggleLayerAlphaLock(targetLayer.id);
                    setLayerMenu(null);
                  }}
                >
                  <span>{targetLayer.alphaLock ? '✓ ' : ''}Travar Transparência (Alpha Lock)</span>
                </button>
              </>
            )}
            <div className="dropdown-sep" />
            <button
              className="dropdown-item"
              onClick={() => {
                setActiveLayer(targetLayer.id);
                addLayer();
                setLayerMenu(null);
              }}
            >
              <span>Nova Camada Acima</span>
              <span style={{ color: 'var(--text-muted)' }}>Ctrl+R</span>
            </button>
            <button
              className="dropdown-item"
              onClick={() => {
                setActiveLayer(targetLayer.id);
                setLayerMenu(null);
                createAdjustment();
              }}
            >
              <span><SlidersHorizontal size={13} /> Nova camada de ajuste</span>
            </button>
            <button
              className="dropdown-item"
              onClick={() => {
                duplicateLayer(targetLayer.id);
                setLayerMenu(null);
              }}
            >
              <span>Duplicar Camada</span>
            </button>
            <div className="dropdown-sep" />
            <button
              className="dropdown-item"
              style={{ color: '#f87171' }}
              onClick={() => {
                deleteSelectedLayers();
                setLayerMenu(null);
              }}
            >
              <span>Excluir Camada{selectedLayerIds.length > 1 ? `s (${selectedLayerIds.length})` : ''}</span>
              <span style={{ color: 'var(--text-muted)' }}>Del</span>
            </button>
          </div>
        );
      })()}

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
