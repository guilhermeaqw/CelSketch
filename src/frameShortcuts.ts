import type { useHarmonyStore } from './store/useHarmonyStore';
import type { useStudio } from './store/illustration';

export function handleFrameShortcut(
  e: KeyboardEvent, s: ReturnType<typeof useHarmonyStore.getState>,
  workspace: ReturnType<typeof useStudio.getState>['workspace'], warmup: boolean
) {
  const lower = e.key.toLowerCase();
  switch (lower) {
    case ',':
    case '<':
    case '.':
    case '>': {
      if (e.defaultPrevented || e.isComposing || e.ctrlKey || e.metaKey) return;
      if (!warmup && workspace !== 'animation') return;
      e.preventDefault();
      const forward = lower === '.' || lower === '>';
      if (warmup) s.setCurrentFrame(s.currentFrame + (forward ? 1 : -1));
      else if (forward) s.nextFrame();
      else s.prevFrame();
      return;
    }
    case 'f5':
      if (warmup) { e.preventDefault(); return; }
      e.preventDefault();
      if (e.shiftKey) s.reduceExposureShiftF5();
      else s.extendExposureF5();
      break;
    case 'f6':
      if (warmup) { e.preventDefault(); return; }
      e.preventDefault();
      s.duplicateFrameToNext();
      break;
  }
}
