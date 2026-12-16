import { useEffect, type RefObject } from 'react';
import { useHarmonyStore } from '../../store/useHarmonyStore';

type Scroller = RefObject<HTMLDivElement>;

export function useTimelineWheelZoom(scrollContainerRef: Scroller) {
  const { setTimelineCellWidth } = useHarmonyStore.getState();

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
  }, [scrollContainerRef, setTimelineCellWidth]);
}

interface FollowOptions {
  scrollContainerRef: Scroller;
  currentFrame: number;
  timelineCellWidth: number;
  isScrubbing: boolean;
  layerColumnWidth: number;
}

export function useFollowPlayhead({
  scrollContainerRef, currentFrame, timelineCellWidth, isScrubbing, layerColumnWidth
}: FollowOptions) {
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
  }, [scrollContainerRef, currentFrame, timelineCellWidth, isScrubbing, layerColumnWidth]);
}
