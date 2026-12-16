import { Point } from '../types/harmony';
import { MAX_SEGMENT_DABS } from './brushGeometry';

/**
 * Returns true if this stroke can be rendered in O(1) incremental segments onto a live stroke canvas
 * during pointermove, avoiding O(N^2) full-stroke re-rendering every animation frame.
 */
export interface LiveDabState {
  started: boolean;
  carry: number;
  dabIndex: number;
  lastPtIdx: number;
  dirX: number;
  dirY: number;
  hasDir: boolean;
}

export function createLiveDabState(): LiveDabState {
  return { started: false, carry: 0, dabIndex: 0, lastPtIdx: 0, dirX: 1, dirY: 0, hasDir: false };
}

interface SteppedDab {
  elapsedMs?:number;
  x: number;
  y: number;
  pressure: number;
  angle: number;
  index: number;
  isDot?: boolean;
}

/**
 * Deterministic stateful arc-length dab walker with smoothed tangent direction.
 * - Defers dab #0 until initial stroke direction is known (eliminating sideways T-bar artifacts!).
 * - Smooths tangent vector with EMA so 1–2px quantized pointer steps never twist elongated nibs!
 * - Flushes the final endpoint cleanly on pen-up (`finalize = true`).
 */
export function stepDabsIncremental(
  pts: Point[],
  spacing: number,
  state: LiveDabState,
  emit: (dab: SteppedDab) => void,
  finalize = false,
  hatch = false
): void {
  if (pts.length === 0) return;
  const step = Number.isFinite(spacing) ? Math.max(0.65, spacing) : 0.65;

  // If single point / tap on finalize, emit a clean dot at pts[0]
  if (!state.started && pts.length === 1) {
    if (finalize) {
      emit({
        x: pts[0].x,
        y: pts[0].y,
        elapsedMs:pts[0].elapsedMs,
        pressure: pts[0].pressure ?? 1,
        angle: 0,
        index: 0,
        isDot: true
      });
      state.started = true;
      state.dabIndex = 1;
    }
    return;
  }

  // Estimate the first hatch tangent across a short chord. Use the same
  // bounded prefix on replay so batching pointer events cannot change it.
  let initialEnd = 0;
  if (hatch && !state.started) {
    const reach = Math.min(step, 3);
    for (let i = 1; i < pts.length; i++) {
      const dx = pts[i].x - pts[0].x;
      const dy = pts[i].y - pts[0].y;
      const len = Math.hypot(dx, dy);
      if (len >= reach || i === 12 || (finalize && i === pts.length - 1)) {
        if (Number.isFinite(len) && len > .0001) {
          state.dirX = dx / len;
          state.dirY = dy / len;
          state.hasDir = true;
        }
        initialEnd = i;
        break;
      }
    }
    if (!initialEnd && !finalize) return;
  }

  for (let i = Math.max(1, state.lastPtIdx + 1); i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const segLen = Math.hypot(dx, dy);
    state.lastPtIdx = i;
    if (!Number.isFinite(segLen)) {
      state.carry = 0;
      continue;
    }
    if (segLen < 0.0001) continue;

    const ux = dx / segLen;
    const uy = dy / segLen;
    if (!state.hasDir) {
      state.dirX = ux;
      state.dirY = uy;
      state.hasDir = true;
    } else if (i > initialEnd) {
      // Smooth tangent vector (faster adaptation on longer segments, calm on 1px micro-jitter)
      const blend = Math.min(0.65, Math.max(0.18, segLen / 8));
      const nx = state.dirX * (1 - blend) + ux * blend;
      const ny = state.dirY * (1 - blend) + uy * blend;
      const nl = Math.hypot(nx, ny);
      if (nl > 0.001) {
        state.dirX = nx / nl;
        state.dirY = ny / nl;
      } else {
        state.dirX = ux;
        state.dirY = uy;
      }
    }
    const angle = Math.atan2(state.dirY, state.dirX);

    if (!state.started) {
      emit({
        x: pts[0].x,
        y: pts[0].y,
        elapsedMs:pts[0].elapsedMs,
        pressure: pts[0].pressure ?? 1,
        angle,
        index: 0
      });
      state.started = true;
      state.carry = 0;
      state.dabIndex = 1;
    }

    const pa = a.pressure ?? 1;
    const pb = b.pressure ?? 1;
    // Spread extreme jumps over the whole segment, including its endpoint.
    const limited = segLen / step > MAX_SEGMENT_DABS;
    let d = step - state.carry;
    for (let n = 1; n <= MAX_SEGMENT_DABS && (limited || d <= segLen); n++) {
      const f = limited ? n / MAX_SEGMENT_DABS : d / segLen;
      emit({
        x: a.x + dx * f,
        y: a.y + dy * f,
        elapsedMs:b.elapsedMs===undefined?undefined:(a.elapsedMs??0)*(1-f)+b.elapsedMs*f,
        pressure: pa + (pb - pa) * f,
        angle,
        index: state.dabIndex++
      });
      d += step;
    }
    state.carry = limited ? 0 : segLen - (d - step);
  }

  if (finalize) {
    const last = pts[pts.length - 1];
    if (!state.started) {
      emit({
        x: pts[0].x,
        y: pts[0].y,
        elapsedMs:pts[0].elapsedMs,
        pressure: pts[0].pressure ?? 1,
        angle: 0,
        index: 0,
        isDot: true
      });
      state.started = true;
      state.dabIndex = 1;
    } else if (state.carry > step * 0.18) {
      emit({
        x: last.x,
        y: last.y,
        elapsedMs:last.elapsedMs,
        pressure: last.pressure ?? 1,
        angle: Math.atan2(state.dirY, state.dirX),
        index: state.dabIndex++
      });
      state.carry = 0;
    }
  }
}
