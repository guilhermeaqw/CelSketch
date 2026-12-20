import type { Point } from '../types/harmony';
import { MAX_SEGMENT_DABS } from './brushGeometry';

/**
 * Espaçamento de dab estilo MyPaint: dabs mais espaçados (menos drawImage
 * por traço) com compensação de alpha por dab para manter a densidade de
 * tinta. A compensação é o opaque_linearize do MyPaint: se N dabs de alpha
 * `a` compõem 1-(1-a)^N, espaçar por um fator f reduz N por f, então
 * alpha_novo = 1-(1-a)^f recompõe a mesma cobertura média ao longo do traço.
 * O fator é por preset: presets macios/de baixa alpha aceitam 1,4x; a trama
 * (textura de hachura) aceita pouco; o binary (pixel art, alpha 1, sem
 * compensação possível) não espaça para não pontilhar linhas de 1-2px.
 * O multiplicador eco (1,55x) continua por cima, sem compensação própria,
 * preservando o visual eco atual em relação ao novo espaçamento.
 */
export const DAB_SPACING_FACTOR: Record<string, number> = {
  csp_line: 1.4,
  air_soft: 1,
  sai_airbrush: 1.4,
  sai_water: 1.4,
  sai_brush: 1.4,
  sai_marker: 1.4,
  sketch_graphite: 1.4,
  sai_pencil: 1.4,
  node_mina: 1.35,
  node_trama: 1.15,
  sai_binary: 1
};

export function dabSpacingFactor(preset: string): number {
  return DAB_SPACING_FACTOR[preset] ?? 1.4;
}

/** Espaçamento histórico (antes do fator), por preset. */
export function baseDabSpacing(preset: string, size: number, ecoMult: number): number {
  switch (preset) {
    case 'node_trama': return Math.max(3, size * .19);
    case 'node_mina': return Math.max(.7, size * .085);
    case 'csp_line': return Math.max(1.1, size * 0.11) * ecoMult;
    case 'air_soft': return Math.max(.65, size * .12 * ecoMult);
    case 'sai_airbrush': return Math.max(1.6, size * 0.16) * ecoMult;
    case 'sai_water': return Math.max(1.2, size * 0.11) * ecoMult;
    case 'sai_brush': return Math.max(1.0, size * 0.10) * ecoMult;
    case 'sai_marker': return Math.max(0.9, size * 0.07) * ecoMult;
    case 'sai_binary': return Math.max(0.75, Math.min(1.5, Math.round(size) * 0.22));
    case 'sketch_graphite': return Math.max(0.9, size * 0.11) * ecoMult;
    case 'sai_pencil': return Math.max(0.85, size * 0.095) * ecoMult;
    default: return Math.max(1.2, size * 0.14) * ecoMult;
  }
}

export function dabSpacingFor(preset: string, size: number, ecoMult: number): number {
  return baseDabSpacing(preset, size, ecoMult) * dabSpacingFactor(preset);
}

/** opaque_linearize: alpha por dab que preserva a densidade ao espaçar. */
export function compensateDabAlpha(alpha: number, factor: number): number {
  if (!Number.isFinite(alpha)) return alpha;
  const a = Math.max(0, Math.min(1, alpha));
  if (!(factor > 1) || a === 0 || a === 1) return a;
  return 1 - Math.pow(1 - a, factor);
}

/**
 * Quantiza a pressão em 64 degraus. Os caches de carimbo (brushTips/
 * brushSurfaces) são chaveados por tipo:cor, sem raio, então quem ganha é o
 * cache de raio por pressão e a estabilidade do alpha entre dabs vizinhos;
 * o erro máximo é 1/128 de pressão, subpixel no raio.
 */
export function quantizePressure(pressure: number, steps = 64): number {
  if (!Number.isFinite(pressure)) return pressure;
  const p = Math.max(0, Math.min(1, pressure));
  return Math.round(p * steps) / steps;
}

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

/**
 * Orçamento total de dabs por traço, no mesmo patamar do teto de intervalos
 * de resampleByDistance (131072). Sem ele, um traço muito longo (rabisco de
 * minutos, importação gigante) gera milhões de dabs num único replay
 * síncrono no pen-up/undo/export e congela a UI; o teto por segmento
 * (MAX_SEGMENT_DABS) não limita o total. Acima do orçamento o espaçamento
 * dobra a cada faixa de orçamento dabs, então o total cresce só
 * logaritmicamente com o comprimento do traço. O multiplicador depende só
 * de dabIndex no início do segmento, logo o caminho live fatiado e o replay
 * final de uma vez geram exatamente a mesma sequência de dabs.
 */
export const STROKE_DAB_BUDGET = 131072;

export function dabBudgetSpacingMultiplier(dabIndex: number): number {
  if (!(dabIndex >= STROKE_DAB_BUDGET)) return 1;
  const tier = Math.floor((dabIndex - STROKE_DAB_BUDGET) / STROKE_DAB_BUDGET) + 1;
  return 2 ** Math.min(20, tier);
}

interface SteppedDab {
  distance?: number;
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
  hatch = false,
  endExclusive = pts.length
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

  for (let i = Math.max(1, state.lastPtIdx + 1); i < endExclusive; i++) {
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
    // Acima do orçamento total, espaça mais e encolhe também o teto por
    // segmento, senão saltos extremos repetidos furam o orçamento.
    const budgetMult = dabBudgetSpacingMultiplier(state.dabIndex);
    const segStep = step * budgetMult;
    const segCap = Math.max(1, Math.ceil(MAX_SEGMENT_DABS / budgetMult));
    // Spread extreme jumps over the whole segment, including its endpoint.
    const limited = segLen / segStep > segCap;
    let d = segStep - state.carry;
    for (let n = 1; n <= segCap && (limited || d <= segLen); n++) {
      const f = limited ? n / segCap : d / segLen;
      emit({
        x: a.x + dx * f,
        distance: limited ? segLen / segCap : segStep,
        y: a.y + dy * f,
        elapsedMs:b.elapsedMs===undefined?undefined:(a.elapsedMs??0)*(1-f)+b.elapsedMs*f,
        pressure: pa + (pb - pa) * f,
        angle,
        index: state.dabIndex++
      });
      d += segStep;
    }
    state.carry = limited ? 0 : segLen - (d - segStep);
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
        distance: state.carry,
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
