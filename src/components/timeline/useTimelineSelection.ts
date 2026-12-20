import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { hasAnyBlockingModal } from '../../store/storeHelpers';
import { useHarmonyStore } from '../../store/useHarmonyStore';
import { frameDeletionTarget } from './timelineKeyboard';

export function useTimelineSelection(hidden: boolean, setHoverPreview: (preview: null) => void) {
  const [selRange, setSelRange] = useState<{ layerId: string; start: number; end: number } | null>(null);
  // Hover is only read by the Delete handler below, never rendered. Keeping it
  // in a ref stops every cell pointerenter/leave from re-rendering the whole
  // timeline panel (all visible tracks x frames) while scrubbing the mouse.
  const hoveredCellRef = useRef<{ layerId: string; frame: number } | null>(null);
  const setHoveredCell = useCallback((next: { layerId: string; frame: number } | null |
    ((prev: { layerId: string; frame: number } | null) => { layerId: string; frame: number } | null)) => {
    hoveredCellRef.current = typeof next === 'function' ? next(hoveredCellRef.current) : next;
  }, []);
  const [timelineFocus, setTimelineFocus] = useState<'layers' | 'frames' | null>(null);
  const { deleteFrameRange, deleteSelectedLayers } = useHarmonyStore.getState();

  const selectDestination = useCallback((layerId: string, frame: number) => {
    setTimelineFocus('frames');
    setHoveredCell(null);
    setSelRange({ layerId, start: frame, end: frame });
  }, [setHoveredCell]);

  // Pointer capture can leave the hover on the origin or a neighbouring cel.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (hidden || e.defaultPrevented) return;
      if (hasAnyBlockingModal(useHarmonyStore.getState())) return;
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement
      ) {
        return;
      }
      if (e.key !== 'Delete' || e.repeat) return;
      // Never hijack Delete when the user has an active pixel selection on the Canvas!
      const storeState = useHarmonyStore.getState();
      if (storeState.activeSelectionPoly && storeState.activeSelectionPoly.length >= 3 && timelineFocus === null) {
        return;
      }

      const range = frameDeletionTarget(timelineFocus, selRange, hoveredCellRef.current);
      if (range) {
        const layer = storeState.layers.find(l => l.id === range.layerId);
        if (!layer || layer.type === 'folder' || layer.locked || layer.adjustment) return;
        e.preventDefault();
        deleteFrameRange(range.layerId, range.start, range.end);
        if (range.start !== range.end) setSelRange(null);
        setHoverPreview(null);
      } else if (timelineFocus === 'layers') {
        e.preventDefault();
        deleteSelectedLayers();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [hidden, timelineFocus, selRange, deleteFrameRange, deleteSelectedLayers, setHoverPreview]);

  // Stable identity between real selection changes so memoized tracks/labels
  // can skip panel re-renders caused by hover previews or playback frames.
  return useMemo(() => ({
    selRange, setSelRange, hoveredCell: hoveredCellRef.current, setHoveredCell,
    timelineFocus, setTimelineFocus, selectDestination
  }), [selRange, setHoveredCell, timelineFocus, selectDestination]);
}
