import type { Point } from '../../types/harmony';
import type { useStrokeSession } from './useStrokeSession';

type Session = Pick<ReturnType<typeof useStrokeSession>,
  'isDrawing' | 'draftStrokeRef' | 'stabilizerCursorRef' | 'stabilizerTipRef' |
  'shiftLineAxisRef' | 'timedStart'>;

// Called before live painting. Return true only while another frame is needed.
export function createIdleStabilizer() {
  let strokeId: string | undefined;
  let target: Point | null = null;
  let previousTime = 0;

  return (session: Session, smoothing: number, zoom: number, now: number) => {
    const draft = session.draftStrokeRef.current;
    const cursor = session.stabilizerCursorRef.current;
    const tip = session.stabilizerTipRef.current;
    const last = draft?.points[draft.points.length - 1];
    if (!session.isDrawing || !draft || !cursor || !tip || !last ||
        !(smoothing > 0 && draft.smoothing > 0) || session.shiftLineAxisRef.current ||
        (draft.tool !== 'brush' && draft.tool !== 'pencil' && draft.tool !== 'eraser')) {
      target = null;
      return false;
    }

    // Pressure-only events at the same position must not restart the pause.
    if (strokeId !== draft.id || target?.x !== cursor.x || target.y !== cursor.y) {
      strokeId = draft.id;
      target = cursor;
      previousTime = now + 32;
    }
    if (last.x === cursor.x && last.y === cursor.y && tip.x === cursor.x && tip.y === cursor.y) return false;
    if (now <= previousTime) return true;

    const dt = now - previousTime;
    previousTime = now;
    // Exponential decay in real time, independent of display refresh rate.
    const remaining = Math.exp(-dt / (18 + smoothing * 0.32));
    const dx = tip.x - cursor.x;
    const dy = tip.y - cursor.y;
    const spacing = 0.75 / Math.max(1, zoom);
    const done = Math.hypot(dx, dy) * remaining <= spacing;
    const pressure = cursor.pressure ?? 1;
    const next: Point = done ? { ...cursor } : {
      x: cursor.x + dx * remaining,
      y: cursor.y + dy * remaining,
      pressure: pressure + ((tip.pressure ?? 1) - pressure) * remaining
    };
    const start = session.timedStart.current;
    if (start !== null && last.elapsedMs !== undefined) {
      next.elapsedMs = Math.max(last.elapsedMs, cursor.elapsedMs ?? 0, now - start);
    }
    session.stabilizerTipRef.current = next;
    const distance = Math.hypot(next.x - last.x, next.y - last.y);
    if (distance >= spacing || (done && distance > 0)) draft.points.push(next);
    return !done;
  };
}
