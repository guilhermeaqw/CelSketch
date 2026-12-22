import { createTipHold } from './utils/tipHold';
import { matchesShortcutCombo } from './utils/shortcuts';
import { useHarmonyStore } from './store/useHarmonyStore';
import { hasAnyBlockingModal } from './store/storeHelpers';

export function installTipKeys(closeConfirmOpenRef:{current:boolean}) {
  const hold = createTipHold();
  function handle(e:KeyboardEvent) {
    const s = useHarmonyStore.getState();
    const sc = s.customShortcuts;
    const direction = matchesShortcutCombo(e, sc.brush_size_inc) ? 1 : matchesShortcutCombo(e, sc.brush_size_dec) ? -1 : 0;
    if (direction) {
      e.preventDefault();
      if (s.activeTool === 'liquify') s.setLiquifySize(s.liquifySize + 10 * direction);
      else if (!e.repeat) {
        const tool = s.activeTool;
        const erase = tool === 'eraser';
        hold.start(e.code || e.key, direction, erase ? s.eraserSize : s.brushSize, (size, previous) => {
          const now = useHarmonyStore.getState();
          if (now.activeTool !== tool || now.showWelcome || hasAnyBlockingModal(now) || closeConfirmOpenRef.current ||
              (erase ? now.eraserSize : now.brushSize) !== previous) return false;
          if (size !== previous) (erase ? now.setEraserSize : now.setBrushSize)(size);
          return true;
        });
      }
      return true;
    }
    return false;
  }
  window.addEventListener('keyup',hold.release,true);
  window.addEventListener('blur',hold.stop);
  document.addEventListener('focusin',hold.stop);
  document.addEventListener('visibilitychange',hold.stop);
  function dispose(){
    hold.stop();
    window.removeEventListener('keyup',hold.release,true);
    window.removeEventListener('blur',hold.stop);
    document.removeEventListener('focusin',hold.stop);
    document.removeEventListener('visibilitychange',hold.stop);
  };
  return {handle,dispose,stop:hold.stop};
}
