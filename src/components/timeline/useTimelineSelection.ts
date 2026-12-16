import { useEffect, useState } from 'react';
import { hasAnyBlockingModal } from '../../store/storeHelpers';
import { useHarmonyStore } from '../../store/useHarmonyStore';
import { frameDeletionTarget } from './timelineKeyboard';

export function useTimelineSelection(hidden: boolean, setHoverPreview: (preview: null) => void) {
  const [selRange, setSelRange] = useState<{ layerId: string; start: number; end: number } | null>(null);
  const [hoveredCell, setHoveredCell] = useState<{ layerId: string; frame: number } | null>(null);
  const [timelineFocus, setTimelineFocus] = useState<'layers' | 'frames' | null>(null);
  const { deleteFrameRange, deleteSelectedLayers } = useHarmonyStore.getState();

  function selectDestination(layerId: string, frame: number) {
    setTimelineFocus('frames');
    setHoveredCell(null);
    setSelRange({ layerId, start: frame, end: frame });
  }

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

      const range = frameDeletionTarget(timelineFocus, selRange, hoveredCell);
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
  }, [hidden, hoveredCell, timelineFocus, selRange, deleteFrameRange, deleteSelectedLayers, setHoverPreview]);

  return { selRange, setSelRange, hoveredCell, setHoveredCell, timelineFocus, setTimelineFocus, selectDestination };
}
