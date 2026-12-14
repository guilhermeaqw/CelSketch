import { useEffect, useState } from 'react';
import { hasAnyBlockingModal } from '../../store/storeHelpers';
import { useHarmonyStore } from '../../store/useHarmonyStore';

export function useTimelineSelection(hidden: boolean, setHoverPreview: (preview: null) => void) {
  const [selRange, setSelRange] = useState<{ layerId: string; start: number; end: number } | null>(null);
  const [hoveredCell, setHoveredCell] = useState<{ layerId: string; frame: number } | null>(null);
  const [timelineFocus, setTimelineFocus] = useState<'layers' | 'frames' | null>(null);
  const { deleteFrameRange, deleteSelectedLayers } = useHarmonyStore.getState();

  // Delete key: deletes hovered frame, OR selected layer(s) when layer list is focused, OR selected frame(s)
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
      if (e.key !== 'Delete') return;
      // Never hijack Delete when the user has an active pixel selection on the Canvas!
      const storeState = useHarmonyStore.getState();
      if (storeState.activeSelectionPoly && storeState.activeSelectionPoly.length >= 3 && timelineFocus === null) {
        return;
      }

      if (selRange && timelineFocus === 'frames' && selRange.start !== selRange.end) {
        e.preventDefault();
        deleteFrameRange(selRange.layerId, selRange.start, selRange.end);
        setSelRange(null);
        setHoverPreview(null);
      } else if (hoveredCell) {
        const hovLayer = storeState.layers.find((l) => l.id === hoveredCell.layerId);
        if (!hovLayer || hovLayer.type === 'folder' || hovLayer.locked) return;
        e.preventDefault();
        deleteFrameRange(hoveredCell.layerId, hoveredCell.frame, hoveredCell.frame);
        setHoverPreview(null);
      } else if (timelineFocus === 'layers') {
        e.preventDefault();
        deleteSelectedLayers();
      } else if (selRange && timelineFocus === 'frames') {
        e.preventDefault();
        deleteFrameRange(selRange.layerId, selRange.start, selRange.end);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [hidden, hoveredCell, timelineFocus, selRange, deleteFrameRange, deleteSelectedLayers, setHoverPreview]);

  return { selRange, setSelRange, hoveredCell, setHoveredCell, timelineFocus, setTimelineFocus };
}
