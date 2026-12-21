import { useState } from 'react';
import { trackPointer, type GestureCleanup } from './trackPointer';

export function useReferenceWindowGestures(
  standalone: boolean,
  activeCleanupRef: GestureCleanup,
  handlePopOutToMonitor: () => Promise<void>
) {
  const [winPos, setWinPos] = useState(() => ({
    x: Math.max(8, Math.round((window.innerWidth - 460) / 2)),
    y: Math.max(32, Math.round((window.innerHeight - 480) / 2))
  }));
  const [winSize, setWinSize] = useState({ w: 460, h: 480 });

  const startWindowDrag = (e: React.PointerEvent) => {
    if (e.button !== 2 && e.button !== 0) return;
    e.preventDefault();
    const { pointerId, screenX, screenY } = e;
    const left = window.screenX, top = window.screenY;
    const handle = e.currentTarget;
    if (handle.hasPointerCapture(pointerId) === false && e.isTrusted) handle.setPointerCapture(pointerId);
    const startX = e.clientX,
      startY = e.clientY;
    const orig = { ...winPos };
    let poppedOut = false;
    const onMove = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      if (standalone) {
        void window.harmonyAPI?.refMove?.(left + ev.screenX - screenX, top + ev.screenY - screenY);
        return;
      }
      if (
        !poppedOut &&
        window.harmonyAPI?.refOpenPopout &&
        (ev.clientX < -18 ||
          ev.clientX > window.innerWidth + 18 ||
          ev.clientY < -18 ||
          ev.clientY > window.innerHeight + 18)
      ) {
        poppedOut = true;
        onUp();
        handlePopOutToMonitor();
        return;
      }
      setWinPos({
        x: Math.max(0, Math.min(window.innerWidth - 120, orig.x + (ev.clientX - startX))),
        y: Math.max(30, Math.min(window.innerHeight - 80, orig.y + (ev.clientY - startY)))
      });
    };
    const onUp = trackPointer(activeCleanupRef, onMove, event=>{
      if(!standalone || !(event instanceof PointerEvent) || event.type!=='pointerup')return;
      const dx=event.screenX-screenX,dy=event.screenY-screenY;
      if(dx||dy)void window.harmonyAPI?.refMove?.(left+dx,top+dy,true);
    }, handle, pointerId);
  };

  const startWindowResize = (e: React.PointerEvent) => {
    if (standalone || e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    const startX = e.clientX,
      startY = e.clientY;
    const orig = { ...winSize };
    const onMove = (ev: PointerEvent) => {
      setWinSize({
        w: Math.max(280, Math.min(window.innerWidth - 32, orig.w + (ev.clientX - startX))),
        h: Math.max(220, Math.min(window.innerHeight - 50, orig.h + (ev.clientY - startY)))
      });
    };
    trackPointer(activeCleanupRef, onMove);
  };

  return { winPos, setWinPos, winSize, startWindowDrag, startWindowResize };
}
