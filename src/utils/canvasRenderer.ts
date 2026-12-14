import {evaluate} from './brushProgram';
import { isSmudge } from './brushCatalog';
import { sizePressure, inkPressure, ribbonInk } from './pressureInk';
import { smudgeRegion } from './smudgeRegion';
import { DrawingLayer, Point, PostProcessSettings, Stroke } from '../types/harmony';
import { getCachedImage, getEffectiveCelSourceFrame, getEffectiveFrameStrokes, getInterpolatedLayerTransform, getLayerEffectiveOpacity, isLayerEffectivelyVisible, preloadFrameImages } from './layerResolver';
import {
  getBinaryCircleStamp,
  getProceduralTip,
  hash2d,
  renderVariableWidthRibbon,
  resampleByDistance,
  smoothPoints,
  subdivideCurve,
  trimEndpointHooks
} from './brushGeometry';
export { getEffectiveCelSourceFrame, getEffectiveFrameStrokes, getInterpolatedLayerTransform, getLayerEffectiveOpacity, isLayerEffectivelyVisible, preloadFrameImages };
export { performFloodFill, performMagicWandPolygon } from './floodFill';
export {
  performEncloseAndFill,
  performOutsideClickSilhouetteFill,
  performSmartBrushFill,
  type SmartFillReference,
  type SmartFillOutcome
} from './smartFill';
import { LINE_SUT_TIP_URL, SKETCH_SUT_TIP_URL, SKETCH_SUT_PAPER_URL } from './customBrushAssets';
import { getFilteredImage } from './filteredImageCache';
import { applyPostProcessToCanvas, hasActivePostProcess } from './postProcessUtils';
import { traceSelectionPath } from './selectionUtils';
import { applyCameraTransformToCtx, getActiveCameraLayer, getInterpolatedCamera } from './cameraUtils';

// Preload extracted .sut brush tip & paper texture images
function preloadBrushImg(url: string): HTMLImageElement {
  const img = new Image();
  img.onload = () => {
    window.dispatchEvent(new Event('celsketch:image-loaded'));
  };
  img.src = url;
  return img;
}

const lineSutImg = preloadBrushImg(LINE_SUT_TIP_URL);
const sketchSutImg = preloadBrushImg(SKETCH_SUT_TIP_URL);
const sketchPaperImg = preloadBrushImg(SKETCH_SUT_PAPER_URL);

// Adaptive hardware detection & Eco mode scaling (runs smoothly on no-GPU PCs, scales up on strong GPUs)
let globalEcoMode = false;

export function setGlobalEcoMode(eco: boolean) {
  globalEcoMode = eco;
}

const tintedSutCache = new Map<string, HTMLCanvasElement>();

function hexToRgbaZero(hex: string): string {
  const clean = hex.replace('#', '');
  if (clean.length === 6) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) {
      return `rgba(${r},${g},${b},0)`;
    }
  }
  return 'rgba(0,0,0,0)';
}

// Reusable zero-allocation scratch canvas + cached paper pattern for Sketch.sut & brush compositing
let sketchScratchCanvas: HTMLCanvasElement | null = null;
let sketchScratchCtx: CanvasRenderingContext2D | null = null;
let sketchPaperPattern: CanvasPattern | null = null;
let blurScratchA: HTMLCanvasElement | null = null;
let blurScratchB: HTMLCanvasElement | null = null;

function getReusableCanvas(slot: 'A' | 'B', w: number, h: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } | null {
  if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) return null;
  const cw = Math.min(3072, Math.max(1, Math.ceil(w)));
  const ch = Math.min(3072, Math.max(1, Math.ceil(h)));
  let c = slot === 'A' ? blurScratchA : blurScratchB;
  if (!c) {
    c = document.createElement('canvas');
    if (slot === 'A') blurScratchA = c;
    else blurScratchB = c;
  }
  if (c.width !== cw || c.height !== ch) {
    c.width = cw;
    c.height = ch;
  }
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  ctx.filter = 'none';
  ctx.clearRect(0, 0, cw, ch);
  return { canvas: c, ctx };
}

function getSketchScratch(w: number, h: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D; pattern: CanvasPattern | null } {
  const cw = Math.min(3072, Math.max(256, Math.ceil(Number.isFinite(w) ? w : 256)));
  const ch = Math.min(3072, Math.max(256, Math.ceil(Number.isFinite(h) ? h : 256)));
  if (!sketchScratchCanvas) {
    sketchScratchCanvas = document.createElement('canvas');
    sketchScratchCanvas.width = cw;
    sketchScratchCanvas.height = ch;
    sketchScratchCtx = sketchScratchCanvas.getContext('2d', { willReadFrequently:true })!;
  } else if (sketchScratchCanvas.width < cw || sketchScratchCanvas.height < ch) {
    sketchScratchCanvas.width = Math.min(3072, Math.max(sketchScratchCanvas.width, cw));
    sketchScratchCanvas.height = Math.min(3072, Math.max(sketchScratchCanvas.height, ch));
    sketchPaperPattern = null; // re-create pattern after resize
  }
  const ctx = sketchScratchCtx!;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  ctx.imageSmoothingEnabled = true;
  ctx.filter = 'none';
  if (!sketchPaperPattern && sketchPaperImg.complete && sketchPaperImg.naturalWidth > 0) {
    sketchPaperPattern = ctx.createPattern(sketchPaperImg, 'repeat');
  }
  return { canvas: sketchScratchCanvas, ctx, pattern: sketchPaperPattern };
}

let onionTintCanvas: HTMLCanvasElement | null = null;
let onionTintCtx: CanvasRenderingContext2D | null = null;

function getOnionTintCanvas(w: number, h: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } | null {
  const tw = Math.max(1, Math.round(w));
  const th = Math.max(1, Math.round(h));
  if (!onionTintCanvas) {
    onionTintCanvas = document.createElement('canvas');
    onionTintCanvas.width = tw;
    onionTintCanvas.height = th;
    onionTintCtx = onionTintCanvas.getContext('2d');
  } else if (onionTintCanvas.width !== tw || onionTintCanvas.height !== th) {
    onionTintCanvas.width = tw;
    onionTintCanvas.height = th;
  }
  if (!onionTintCtx) return null;
  onionTintCtx.setTransform(1, 0, 0, 1, 0, 0);
  onionTintCtx.globalAlpha = 1;
  onionTintCtx.globalCompositeOperation = 'source-over';
  onionTintCtx.clearRect(0, 0, tw, th);
  return { canvas: onionTintCanvas, ctx: onionTintCtx };
}

function getTintedSutTip(kind: 'line' | 'sketch', color: string): HTMLCanvasElement | null {
  const src = kind === 'line' ? lineSutImg : sketchSutImg;
  if (!src.complete || src.naturalWidth === 0) return null;
  const key = `sut:${kind}:${color}`;
  const cached = tintedSutCache.get(key);
  if (cached) return cached;
  if (tintedSutCache.size > 120) {
    const first = tintedSutCache.keys().next().value;
    if (first) tintedSutCache.delete(first);
  }
  const c = document.createElement('canvas');
  c.width = src.naturalWidth;
  c.height = src.naturalHeight;
  const cctx = c.getContext('2d')!;
  cctx.drawImage(src, 0, 0);
  cctx.globalCompositeOperation = 'source-in';
  cctx.fillStyle = color;
  cctx.fillRect(0, 0, c.width, c.height);

  // Softly round/taper the raw PNG borders so square cut-off ends NEVER appear on stroke tips or corners!
  cctx.globalCompositeOperation = 'destination-in';
  if (kind === 'line') {
    // Preserve 100% of the organic textured sides while rounding the flat top/bottom of the 23x91 nib
    const cx = c.width / 2;
    const cy = c.height / 2;
    cctx.save();
    cctx.translate(cx, cy);
    cctx.scale(cx, cy);
    const rg = cctx.createRadialGradient(0, 0, 0.42, 0, 0, 1.0);
    rg.addColorStop(0, 'rgba(0,0,0,1)');
    rg.addColorStop(0.74, 'rgba(0,0,0,0.96)');
    rg.addColorStop(0.92, 'rgba(0,0,0,0.45)');
    rg.addColorStop(1, 'rgba(0,0,0,0)');
    cctx.fillStyle = rg;
    cctx.beginPath();
    cctx.arc(0, 0, 1.0, 0, Math.PI * 2);
    cctx.fill();
    cctx.restore();
  } else {
    // Subtle outer vignette on Sketch.sut so the bottom edge of the triangular chalk stamp doesn't leave sharp cuts
    const cx = c.width / 2;
    const cy = c.height / 2;
    const maxR = Math.max(cx, cy);
    const rg = cctx.createRadialGradient(cx, cy, maxR * 0.45, cx, cy, maxR * 0.98);
    rg.addColorStop(0, 'rgba(0,0,0,1)');
    rg.addColorStop(0.8, 'rgba(0,0,0,0.92)');
    rg.addColorStop(1, 'rgba(0,0,0,0)');
    cctx.fillStyle = rg;
    cctx.fillRect(0, 0, c.width, c.height);
  }
  cctx.globalCompositeOperation = 'source-over';
  tintedSutCache.set(key, c);
  return c;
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
function stepDabsIncremental(
  pts: Point[],
  spacing: number,
  state: LiveDabState,
  emit: (dab: SteppedDab) => void,
  finalize = false
): void {
  if (pts.length === 0) return;
  const step = Math.max(0.65, spacing);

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

  for (let i = Math.max(1, state.lastPtIdx + 1); i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const segLen = Math.hypot(dx, dy);
    state.lastPtIdx = i;
    if (segLen < 0.0001) continue;

    const ux = dx / segLen;
    const uy = dy / segLen;
    if (!state.hasDir) {
      state.dirX = ux;
      state.dirY = uy;
      state.hasDir = true;
    } else {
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
    let d = step - state.carry;
    while (d <= segLen) {
      const f = d / segLen;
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
    state.carry = segLen - (d - step);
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

/**
 * Returns true if this stroke uses O(1) stateful incremental dab stamping (100% pixel-identical live & committed!).
 */
export function canRenderLiveIncremental(stroke: Stroke): boolean {
  if (stroke.tool !== 'brush' && stroke.tool !== 'pencil') return false;
  const p = stroke.preset || 'sai_pen';
  return (
    p === 'node_trama' || p === 'node_mina' ||
    p === 'csp_line' ||
    p === 'sai_airbrush' ||
    p === 'sai_water' ||
    p === 'sai_brush' ||
    p === 'sai_marker' ||
    p === 'sai_binary' ||
    p === 'sketch_graphite' ||
    p === 'sai_pencil'
  );
}

/**
 * True if this incremental dab brush needs a scratch buffer at alpha=1 composited once at stroke.opacity
 * (non-compounding brushes like Line.sut and Binary Pen when opacity < 1).
 */
export function liveIncrementalUsesScratch(stroke: Stroke): boolean {
  const p = stroke.preset || 'sai_pen';
  return (p === 'csp_line' || p === 'sai_binary') && stroke.opacity < 0.99 && stroke.tool !== 'eraser';
}

function getIncrementalDabSpacing(preset: string, size: number, ecoMult: number): number {
  switch (preset) {
    case 'node_trama':return Math.max(3,size*.19);
    case 'node_mina':return Math.max(.7,size*.085);
    case 'csp_line':
      return Math.max(1.1, size * 0.11) * ecoMult;
    case 'sai_airbrush':
      return Math.max(1.6, size * 0.16) * ecoMult;
    case 'sai_water':
      return Math.max(1.2, size * 0.11) * ecoMult;
    case 'sai_brush':
      return Math.max(1.0, size * 0.10) * ecoMult;
    case 'sai_marker':
      return Math.max(0.9, size * 0.07) * ecoMult;
    case 'sai_binary':
      return Math.max(0.75, Math.min(1.5, Math.round(size) * 0.22));
    case 'sketch_graphite':
      return Math.max(0.9, size * 0.11) * ecoMult;
    case 'sai_pencil':
      return Math.max(0.85, size * 0.095) * ecoMult;
    default:
      return Math.max(1.2, size * 0.14) * ecoMult;
  }
}

/**
 * Shared dab-stamping routine used identically by BOTH live incremental drawing AND final committed renderStroke!
 * Guarantees 0.00% visual difference between drawing and releasing the mouse/pen.
 */
function renderIncrementalDabsWithState(
  ctx: CanvasRenderingContext2D,
  stroke: Stroke,
  state: LiveDabState,
  tipColor: string,
  baseOpacity: number,
  isScratchAlphaOne: boolean,
  finalize = false
): void {
  const preset = stroke.preset || 'sai_pen';
  const minRatio = stroke.minSizeRatio ?? 0.05;
  const ecoMult = globalEcoMode ? 1.55 : 1;
  const spacing = getIncrementalDabSpacing(preset, stroke.size, ecoMult);
  const srcPts = finalize ? trimEndpointHooks(stroke.points) : stroke.points;

  const calcDabRadius = (pressure: number) => {
    if (minRatio >= 0.99) return Math.max(0.4, stroke.size / 2);
    const p = Math.max(0.02, Math.min(1, pressure));
    const width = stroke.size * (minRatio + (1 - minRatio) * Math.pow(p, 1.25));
    return Math.max(0.4, width / 2);
  };

  if(preset==='node_trama'||preset==='node_mina'){
    const mapping=stroke.pressureMapping;
    const tip=preset==='node_mina'?getProceduralTip('graphite',tipColor):null;
    stepDabsIncremental(srcPts,spacing,state,pt=>{
      const r=calcDabRadius(sizePressure(stroke,pt.pressure,pt));
      const shape=mapping?.shapeCode?evaluate(mapping.shapeCode,pt.pressure,pt.x,pt.y,mapping.seed??0,pt.elapsedMs):.5;
      const amount=inkPressure(stroke,pt.pressure,1,pt);
      ctx.save();
      ctx.translate(pt.x,pt.y);
      if(tip){
        ctx.rotate(hash2d(pt.index,7.13)*Math.PI);
        ctx.translate(0,r*(shape-.7)*.48);
        ctx.scale(1.16,.5+.42*shape);
        ctx.globalAlpha=baseOpacity*amount;
        ctx.drawImage(tip,-r,-r,r*2,r*2);
      }else{
        // A tapered dry nib, tilted across the direction of travel.
        ctx.rotate(pt.angle+.72+.88*shape);
        const w=Math.max(.48,stroke.size*.024)*(.68+shape*.65);
        ctx.globalAlpha=baseOpacity*amount;
        ctx.fillStyle=tipColor;
        ctx.beginPath();ctx.moveTo(-r,0);
        ctx.quadraticCurveTo(-r*.14,-w*1.8,r,0);
        ctx.quadraticCurveTo(r*.08,w*1.6,-r,0);
        ctx.fill();
      }
      ctx.restore();
    },finalize);
  } else if (preset === 'csp_line') {
    const tip = getTintedSutTip('line', tipColor);
    if (!tip) return;
    ctx.globalAlpha = isScratchAlphaOne ? 1 : baseOpacity;
    stepDabsIncremental(
      srcPts,
      spacing,
      state,
      (pt) => {
        if(stroke.pressureMapping) ctx.globalAlpha=(isScratchAlphaOne?1:baseOpacity)*inkPressure(stroke,pt.pressure,1,pt);
        const p = minRatio >= 0.99 ? 1 : Math.max(0.02, Math.min(1, sizePressure(stroke,pt.pressure,pt)));
        const diam =
          minRatio >= 0.99
            ? Math.max(1.0, stroke.size)
            : Math.max(0.9, stroke.size * (minRatio + (1 - minRatio) * Math.pow(p, 1.38)));
        if (pt.isDot) {
          ctx.fillStyle = tipColor;
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, diam * 0.5, 0, Math.PI * 2);
          ctx.fill();
          return;
        }
        // Organic textured ink nib aligned smoothly along travel direction with rounded ends (ZERO square T-bars!)
        const w = diam * 0.96;
        const h = diam * 1.28;
        ctx.save();
        ctx.translate(pt.x, pt.y);
        ctx.rotate(pt.angle + Math.PI / 2);
        ctx.drawImage(tip, -w / 2, -h / 2, w, h);
        ctx.restore();
      },
      finalize
    );
  } else if (preset === 'sai_airbrush') {
    const tip = getProceduralTip('soft', tipColor);
    stepDabsIncremental(
      srcPts,
      spacing,
      state,
      (pt) => {
        const p = minRatio >= 0.99 ? 1 : Math.max(0.04, Math.min(1, sizePressure(stroke,pt.pressure,pt)));
        const r = Math.max(2.2, calcDabRadius(p) * 1.48);
        ctx.globalAlpha = Math.min(1, baseOpacity * 0.085 * inkPressure(stroke,pt.pressure,(0.35 + 0.65 * p),pt));
        ctx.drawImage(tip, pt.x - r, pt.y - r, r * 2, r * 2);
      },
      finalize
    );
  } else if (preset === 'sai_water') {
    const tip = getProceduralTip('water', tipColor);
    stepDabsIncremental(
      srcPts,
      spacing,
      state,
      (pt) => {
        const p = minRatio >= 0.99 ? 1 : Math.max(0.06, Math.min(1, sizePressure(stroke,pt.pressure,pt)));
        const r = Math.max(1.8, calcDabRadius(p) * 1.18);
        const rot = hash2d(pt.index, 3.71) * Math.PI * 2;
        ctx.save();
        ctx.translate(pt.x, pt.y);
        ctx.rotate(rot);
        ctx.globalAlpha = Math.min(0.85, baseOpacity * 0.13 * inkPressure(stroke,pt.pressure,(0.35 + 0.65 * p),pt));
        ctx.drawImage(tip, -r, -r, r * 2, r * 2);
        ctx.restore();
      },
      finalize
    );
  } else if (preset === 'sai_brush') {
    const tip = getProceduralTip('bristle', tipColor);
    stepDabsIncremental(
      srcPts,
      spacing,
      state,
      (pt) => {
        const p = minRatio >= 0.99 ? 1 : Math.max(0.06, Math.min(1, sizePressure(stroke,pt.pressure,pt)));
        const r = Math.max(1.8, calcDabRadius(p) * 1.12);
        ctx.save();
        ctx.translate(pt.x, pt.y);
        ctx.rotate(pt.angle);
        ctx.globalAlpha = Math.min(1, baseOpacity * inkPressure(stroke,pt.pressure,(0.24 + 0.55 * p),pt));
        ctx.drawImage(tip, -r, -r, r * 2, r * 2);
        ctx.restore();
      },
      finalize
    );
  } else if (preset === 'sai_marker') {
    ctx.fillStyle = tipColor;
    ctx.globalAlpha = Math.min(1, baseOpacity * 0.32);
    stepDabsIncremental(
      srcPts,
      spacing,
      state,
      (pt) => {
        if(stroke.pressureMapping) ctx.globalAlpha=baseOpacity*.32*inkPressure(stroke,pt.pressure,1,pt);
        const p = minRatio >= 0.99 ? 1 : Math.max(0.2, Math.min(1, sizePressure(stroke,pt.pressure,pt)));
        const r = Math.max(1.5, calcDabRadius(p));
        ctx.save();
        ctx.translate(pt.x, pt.y);
        ctx.rotate(-Math.PI / 4);
        ctx.beginPath();
        ctx.ellipse(0, 0, r * 1.25, r * 0.36, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      },
      finalize
    );
  } else if (preset === 'sai_binary') {
    const sz = Math.max(1, Math.round(stroke.size));
    const stamp = sz > 1 ? getBinaryCircleStamp(sz, tipColor) : null;
    const half = sz / 2;
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = tipColor;
    ctx.globalAlpha = isScratchAlphaOne ? 1 : baseOpacity;
    stepDabsIncremental(
      srcPts,
      spacing,
      state,
      (pt) => {
        if(stroke.pressureMapping) ctx.globalAlpha=(isScratchAlphaOne?1:baseOpacity)*inkPressure(stroke,pt.pressure,1,pt);
        if (stamp) {
          ctx.drawImage(stamp, Math.round(pt.x - half), Math.round(pt.y - half));
        } else {
          ctx.fillRect(Math.round(pt.x), Math.round(pt.y), 1, 1);
        }
      },
      finalize
    );
  } else if (preset === 'sketch_graphite' || preset === 'sai_pencil') {
    const isGraphite = preset === 'sketch_graphite';
    const tip = getProceduralTip(isGraphite ? 'graphite' : 'pencil', tipColor);
    stepDabsIncremental(
      srcPts,
      spacing,
      state,
      (pt) => {
        const p = minRatio >= 0.99 ? 1 : Math.max(0.04, Math.min(1, sizePressure(stroke,pt.pressure,pt)));
        const r = Math.max(1.1, calcDabRadius(p) * (isGraphite ? 1.14 : 1.05));
        const rot = hash2d(pt.index, 7.13) * Math.PI * 2;
        ctx.save();
        ctx.translate(pt.x, pt.y);
        ctx.rotate(rot);
        ctx.globalAlpha = Math.min(1, baseOpacity * inkPressure(stroke,pt.pressure,(isGraphite ? 0.2 + 0.65 * p : 0.24 + 0.66 * p),pt));
        ctx.drawImage(tip, -r, -r, r * 2, r * 2);
        ctx.restore();
      },
      finalize
    );
  }
}

/**
 * O(1) incremental live stroke renderer for dab-stamped brushes.
 * Uses the exact same stepDabsIncremental + renderIncrementalDabsWithState engine as renderStroke(),
 * guaranteeing 100% pixel-identical shape & opacity when releasing the mouse/pen!
 */
export function renderLiveStrokeIncremental(
  ctx: CanvasRenderingContext2D,
  stroke: Stroke,
  state: LiveDabState,
  isScratchAlphaOne: boolean
): void {
  if (stroke.points.length === 0) return;
  ctx.save();
  try {
    if (stroke.clipPolys && stroke.clipPolys.length > 0) {
      const cw = ctx.canvas?.width || 10000;
      const ch = ctx.canvas?.height || 10000;
      traceSelectionPath(ctx, stroke.clipPolys, Boolean(stroke.clipInverted), cw, ch);
      ctx.clip('evenodd');
    }
    const tipColor = stroke.tool === 'eraser' ? '#000000' : stroke.color;
    ctx.globalCompositeOperation = isScratchAlphaOne
      ? 'source-over'
      : stroke.alphaLock
      ? 'source-atop'
      : 'source-over';
    ctx.fillStyle = tipColor;
    ctx.strokeStyle = tipColor;
    renderIncrementalDabsWithState(ctx, stroke, state, tipColor, stroke.opacity, isScratchAlphaOne);
  } finally {
    ctx.restore();
  }
}

export function renderStroke(
  ctx: CanvasRenderingContext2D,
  stroke: Stroke,
  tintColor?: string,
  opacityMultiplier = 1
) {
  if (stroke.points.length === 0 && stroke.tool !== 'image') return;

  ctx.save();
  try {
  // Clip stroke strictly inside active selection polygon(s) if drawn while a selection was active!
  const smudge = isSmudge(stroke.preset) && (stroke.tool === 'brush' || stroke.tool === 'pencil');
  if (!smudge && stroke.clipPolys && stroke.clipPolys.length > 0) {
    const cw = ctx.canvas?.width || 10000;
    const ch = ctx.canvas?.height || 10000;
    traceSelectionPath(ctx, stroke.clipPolys, Boolean(stroke.clipInverted), cw, ch);
    ctx.clip('evenodd');
  }
  ctx.globalAlpha = stroke.opacity * opacityMultiplier;

  const activeColor = tintColor || stroke.color;

  if (stroke.tool === 'eraser' || stroke.tool === 'erase_poly') {
    ctx.globalCompositeOperation = 'destination-out';
    ctx.strokeStyle = 'rgba(0,0,0,1)';
    ctx.fillStyle = 'rgba(0,0,0,1)';
  } else {
    ctx.globalCompositeOperation = stroke.alphaLock ? 'source-atop' : 'source-over';
    ctx.strokeStyle = activeColor;
    ctx.fillStyle = activeColor;
  }

  ctx.lineWidth = stroke.size;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  const pts = stroke.points;

  if (stroke.tool === 'brush' || stroke.tool === 'pencil' || stroke.tool === 'eraser') {
    const minRatio = stroke.minSizeRatio ?? 0.05;
    const preset = stroke.preset || 'sai_pen';
    const ecoMult = globalEcoMode ? 1.55 : 1;
    const tipColor = stroke.tool === 'eraser' ? '#000000' : activeColor;
    const baseOp = stroke.opacity * opacityMultiplier;

    // Unified deterministic path for all 8 incremental dab brushes (100% pixel-identical live & committed!)
    if (
      stroke.tool !== 'eraser' &&
      (preset === 'node_trama' || preset === 'node_mina' || preset === 'csp_line' ||
        preset === 'sai_airbrush' ||
        preset === 'sai_water' ||
        preset === 'sai_brush' ||
        preset === 'sai_marker' ||
        preset === 'sai_binary' ||
        preset === 'sketch_graphite' ||
        preset === 'sai_pencil')
    ) {
      const needsScratch = (preset === 'csp_line' || preset === 'sai_binary') && baseOp < 0.99;
      if (needsScratch) {
        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        for (const pt of pts) {
          if (pt.x < minX) minX = pt.x;
          if (pt.y < minY) minY = pt.y;
          if (pt.x > maxX) maxX = pt.x;
          if (pt.y > maxY) maxY = pt.y;
        }
        const pad = Math.ceil(stroke.size * 2.2) + 8;
        const bx = Math.floor(minX - pad);
        const by = Math.floor(minY - pad);
        const bw = Math.max(4, Math.ceil(maxX - minX + pad * 2));
        const bh = Math.max(4, Math.ceil(maxY - minY + pad * 2));
        const scratch = bw <= 3072 && bh <= 3072 ? getSketchScratch(bw, bh) : null;
        if (scratch) {
          const sctx = scratch.ctx;
          sctx.clearRect(0, 0, bw, bh);
          sctx.save();
          sctx.translate(-bx, -by);
          renderIncrementalDabsWithState(sctx, stroke, createLiveDabState(), tipColor, 1, true, true);
          sctx.restore();
          if (preset === 'sai_binary') ctx.imageSmoothingEnabled = false;
          ctx.globalAlpha = baseOp;
          ctx.drawImage(scratch.canvas, 0, 0, bw, bh, bx, by, bw, bh);
          return;
        }
      }
      renderIncrementalDabsWithState(ctx, stroke, createLiveDabState(), tipColor, baseOp, false, true);
      return;
    }

    const smoothed = smoothPoints(pts, stroke.smoothing ?? 35);
    const curvePts = subdivideCurve(smoothed);

    const calcRadius = (pressure: number, _idx: number, _total: number, point=curvePts[_idx]) => {
      // Uniform single size when pen pressure is disabled (minRatio >= 0.99)
      if (minRatio >= 0.99) {
        return Math.max(0.4, stroke.size / 2);
      }
      // Clean, faithful pressure response (ZERO artificial index-pinched necks on thick starts!)
      const p = Math.max(0.02, Math.min(1, sizePressure(stroke,pressure,point)));
      const curveExp = preset === 'sai_inkpen' ? 1.68 : preset === 'sai_pen' ? 1.35 : 1.25;
      const width = stroke.size * (minRatio + (1 - minRatio) * Math.pow(p, curveExp));
      return Math.max(0.35, width / 2);
    };

    if (stroke.pressureMapping && ['sai_pen','sai_inkpen','node_sumi','node_kuro'].includes(preset)) {
      ribbonInk(ctx,curvePts,stroke.size,tipColor,stroke.pressureMapping);
      renderVariableWidthRibbon(ctx,curvePts,calcRadius);
      return;
    }
    if (preset === 'csp_sketch') {
      // Sketch.sut (鉛筆R): zero-allocation reusable scratch canvas + world-space paper grain
      const tip = getTintedSutTip('sketch', tipColor);
      if (tip) {
        const spacing = Math.max(1.3, stroke.size * 0.14) * ecoMult;
        const dabs = resampleByDistance(curvePts, spacing);

        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        for (const pt of dabs) {
          if (pt.x < minX) minX = pt.x;
          if (pt.y < minY) minY = pt.y;
          if (pt.x > maxX) maxX = pt.x;
          if (pt.y > maxY) maxY = pt.y;
        }
        const pad = Math.ceil(stroke.size * 1.4) + 6;
        const bx = Math.floor(minX - pad);
        const by = Math.floor(minY - pad);
        const bw = Math.max(4, Math.ceil(maxX - minX + pad * 2));
        const bh = Math.max(4, Math.ceil(maxY - minY + pad * 2));

        const usePaper = sketchPaperImg.complete && sketchPaperImg.naturalWidth > 0 && bw <= 3072 && bh <= 3072;
        const scratch = usePaper ? getSketchScratch(bw, bh) : null;
        const targetCtx = scratch ? scratch.ctx : ctx;

        if (scratch) {
          targetCtx.clearRect(0, 0, bw, bh);
          targetCtx.save();
          targetCtx.translate(-bx, -by);
        }

        const aspect = tip.height / Math.max(1, tip.width);
        for (let i = 0; i < dabs.length; i++) {
          const pt = dabs[i];
          const p = minRatio >= 0.99 ? 1 : Math.max(0.04, Math.min(1, pt.pressure ?? 1));
          const diam =
            minRatio >= 0.99
              ? Math.max(1.4, stroke.size)
              : Math.max(1.2, stroke.size * (minRatio + (1 - minRatio) * Math.pow(sizePressure(stroke,p,pt), 1.25)));
          const w = diam * 1.06;
          const h = diam * aspect * 0.84;
          const randRot = (hash2d(i, 5.19) - 0.5) * 0.58;
          targetCtx.save();
          targetCtx.translate(pt.x, pt.y);
          targetCtx.rotate(pt.angle + randRot);
          targetCtx.globalAlpha = Math.min(1, 0.58 * inkPressure(stroke,pt.pressure??1,(0.28 + 0.72 * p),pt) * (scratch ? 1 : stroke.opacity * opacityMultiplier));
          targetCtx.drawImage(tip, -w / 2, -h / 2, w, h);
          targetCtx.restore();
        }

        if (scratch) {
          targetCtx.restore();
          if (scratch.pattern) {
            const pw = sketchPaperImg.naturalWidth;
            const ph = sketchPaperImg.naturalHeight;
            const ox = ((bx % pw) + pw) % pw;
            const oy = ((by % ph) + ph) % ph;
            targetCtx.save();
            targetCtx.globalCompositeOperation = 'destination-out';
            targetCtx.globalAlpha = 0.42;
            targetCtx.translate(-ox, -oy);
            targetCtx.fillStyle = scratch.pattern;
            targetCtx.fillRect(ox, oy, bw, bh);
            targetCtx.restore();
          }
          ctx.globalAlpha = stroke.opacity * opacityMultiplier;
          ctx.drawImage(scratch.canvas, 0, 0, bw, bh, bx, by, bw, bh);
        }
      } else {
        renderVariableWidthRibbon(ctx, curvePts, calcRadius);
      }
    } else if (preset === 'sai_airbrush') {
      // Distance-resampled Gaussian Feathered Airbrush / Soft Eraser
      const tip = getProceduralTip('soft', tipColor);
      const spacing = Math.max(2.0, stroke.size * 0.22) * ecoMult;
      const dabs = resampleByDistance(curvePts, spacing);
      for (let i = 0; i < dabs.length; i++) {
        const pt = dabs[i];
        const p = minRatio >= 0.99 ? 1 : Math.max(0.05, Math.min(1, pt.pressure ?? 1));
        const r = Math.max(2.5, calcRadius(p, i, dabs.length,pt) * 1.45);
        ctx.globalAlpha = Math.min(1, stroke.opacity * opacityMultiplier * 0.11 * inkPressure(stroke,pt.pressure??1,(0.35 + 0.65 * p),pt));
        ctx.drawImage(tip, pt.x - r, pt.y - r, r * 2, r * 2);
      }
    } else if (preset === 'blur_soft' && stroke.tool !== 'eraser') {
      // Real Pixel Blur Brush: softly blurs existing pixels on the layer along the stroke path!
      const srcCanvas = ctx.canvas;
      if (srcCanvas && srcCanvas.width > 0 && srcCanvas.height > 0 && curvePts.length > 0) {
        const spacing = Math.max(3, stroke.size * 0.28) * ecoMult;
        const dabs = resampleByDistance(curvePts, spacing);
        const maxR = Math.max(4, stroke.size * 0.85);
        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        for (const pt of dabs) {
          if (pt.x < minX) minX = pt.x;
          if (pt.y < minY) minY = pt.y;
          if (pt.x > maxX) maxX = pt.x;
          if (pt.y > maxY) maxY = pt.y;
        }
        const pad = Math.ceil(maxR + 14);
        const bx = Math.max(0, Math.floor(minX - pad));
        const by = Math.max(0, Math.floor(minY - pad));
        const ex = Math.min(srcCanvas.width, Math.ceil(maxX + pad));
        const ey = Math.min(srcCanvas.height, Math.ceil(maxY + pad));
        const bw = ex - bx;
        const bh = ey - by;
        if (bw > 2 && bh > 2) {
          const blurPx = Math.max(1.5, Math.min(14, stroke.size * 0.18 * stroke.opacity));
          const blurBuf = getReusableCanvas('A', bw, bh);
          const maskBuf = getReusableCanvas('B', bw, bh);
          if (blurBuf && maskBuf) {
            const { canvas: blurCanvas, ctx: bctx } = blurBuf;
            const { canvas: maskCanvas, ctx: mctx } = maskBuf;
            bctx.filter = `blur(${blurPx.toFixed(1)}px)`;
            bctx.drawImage(srcCanvas, bx, by, bw, bh, 0, 0, bw, bh);
            bctx.filter = 'none';
            const softTip = getProceduralTip('soft', '#000000');
            for (let i = 0; i < dabs.length; i++) {
              const pt = dabs[i];
              const p = minRatio >= 0.99 ? 1 : Math.max(0.15, Math.min(1, pt.pressure ?? 1));
              const r = Math.max(3, calcRadius(p, i, dabs.length,pt) * 1.15);
              mctx.globalAlpha = Math.min(1, stroke.opacity * opacityMultiplier * inkPressure(stroke,pt.pressure??1,(0.35 + 0.65 * p),pt));
              mctx.drawImage(softTip, pt.x - bx - r, pt.y - by - r, r * 2, r * 2);
            }
            bctx.globalCompositeOperation = 'destination-in';
            bctx.drawImage(maskCanvas, 0, 0);
            ctx.save();
            ctx.globalAlpha = 1;
            ctx.globalCompositeOperation = 'source-atop';
            ctx.drawImage(blurCanvas, bx, by);
            ctx.restore();
          }
        }
      }
    } else if (isSmudge(preset) && stroke.tool !== 'eraser') {
      // Real Pixel Smudge Brush: picks up existing pixels and drags/blends them along the stroke!
      const srcCanvas = ctx.canvas;
      if (srcCanvas && srcCanvas.width > 0 && srcCanvas.height > 0 && curvePts.length > 0) {
        const spacing = Math.max(2, stroke.size * 0.18) * ecoMult;
        const dabs = resampleByDistance(curvePts, spacing);
        const brushDiam = Math.max(6, Math.min(160, Math.round(stroke.size * 1.25)));
        const half = brushDiam / 2;
        const tip = getProceduralTip('soft', '#000000');
        const local = smudgeRegion(ctx, dabs, brushDiam, tip);
        const pctx = local?.pickup ?? getReusableCanvas('A', brushDiam, brushDiam)?.ctx;
        if (pctx && dabs.length > 0) {
          const pickup = pctx.canvas;
          const softTip = local?.mask ?? tip;
          const dest = local?.region ?? ctx;
          const dx = half + (local?.x ?? 0), dy = half + (local?.y ?? 0);
          // Clip the individual dabs, not the copied region, so a selection
          // edge is blended exactly once and pickup still samples both sides.
          if (stroke.clipPolys?.length) {
            if (local) dest.save();
            traceSelectionPath(dest, stroke.clipPolys, Boolean(stroke.clipInverted),
              srcCanvas.width, srcCanvas.height, local?.x, local?.y);
            dest.clip('evenodd');
          }
          // Initialize pickup from first dab
          pctx.clearRect(0, 0, brushDiam, brushDiam);
          pctx.drawImage(dest.canvas, dabs[0].x - dx, dabs[0].y - dy, brushDiam, brushDiam, 0, 0, brushDiam, brushDiam);
          pctx.globalCompositeOperation = 'destination-in';
          pctx.drawImage(softTip, 0, 0, brushDiam, brushDiam);
          pctx.globalCompositeOperation = 'source-over';

          const strength = Math.max(0.15, Math.min(0.88, stroke.opacity * opacityMultiplier * 0.78));
          for (let i = 1; i < dabs.length; i++) {
            const pt = dabs[i];
            const p = minRatio >= 0.99 ? 1 : Math.max(0.15, Math.min(1, pt.pressure ?? 1));
            const dabAlpha = Math.min(0.92, strength * inkPressure(stroke,pt.pressure??1,(0.4 + 0.6 * p),pt));
            dest.save();
            dest.globalAlpha = dabAlpha;
            const diameter=stroke.pressureMapping
              ? Math.max(1,brushDiam*(minRatio+(1-minRatio)*sizePressure(stroke,pt.pressure??1,pt)))
              : brushDiam;
            const left=pt.x-dx+(brushDiam-diameter)/2;
            const top=pt.y-dy+(brushDiam-diameter)/2;
            dest.drawImage(pickup,left,top,diameter,diameter);
            dest.restore();

            // Refresh pickup buffer from the newly blended canvas area
            pctx.globalCompositeOperation = 'source-over';
            pctx.globalAlpha = 0.35;
            pctx.drawImage(dest.canvas,left,top,diameter,diameter,0,0,brushDiam,brushDiam);
            pctx.globalAlpha = 1;
            pctx.globalCompositeOperation = 'destination-in';
            pctx.drawImage(softTip, 0, 0, brushDiam, brushDiam);
            pctx.globalCompositeOperation = 'source-over';
          }
          if (local && stroke.clipPolys?.length) dest.restore();
          local?.commit();
        }
      }
    } else if (preset === 'blur_soft' || isSmudge(preset)) {
      // Eraser fallback if user selected soft blur/smudge preset as eraser
      const tip = getProceduralTip('soft', tipColor);
      const spacing = Math.max(2.0, stroke.size * 0.22) * ecoMult;
      const dabs = resampleByDistance(curvePts, spacing);
      for (let i = 0; i < dabs.length; i++) {
        const pt = dabs[i];
        const p = Math.max(0.05, Math.min(1, pt.pressure ?? 1));
        const r = Math.max(2.5, calcRadius(p, i, dabs.length,pt) * 1.45);
        ctx.globalAlpha = Math.min(1, stroke.opacity * opacityMultiplier * 0.14 * (0.35 + 0.65 * p));
        ctx.drawImage(tip, pt.x - r, pt.y - r, r * 2, r * 2);
      }
    } else if (preset === 'sai_water') {
      // Watercolor Wash: distance-resampled translucent pigment with subtle wet-edge ring
      const tip = getProceduralTip('water', tipColor);
      const spacing = Math.max(1.5, stroke.size * 0.16) * ecoMult;
      const dabs = resampleByDistance(curvePts, spacing);
      for (let i = 0; i < dabs.length; i++) {
        const pt = dabs[i];
        const p = minRatio >= 0.99 ? 1 : Math.max(0.08, Math.min(1, pt.pressure ?? 1));
        const r = Math.max(2, calcRadius(p, i, dabs.length,pt) * 1.15);
        ctx.globalAlpha = Math.min(0.85, stroke.opacity * opacityMultiplier * 0.22 * (0.4 + 0.6 * p));
        ctx.drawImage(tip, pt.x - r, pt.y - r, r * 2, r * 2);
      }
    } else if (preset === 'sai_brush') {
      // Painterly Bristle Brush: rotating multi-strand bristles along stroke direction + pressure buildup
      const tip = getProceduralTip('bristle', tipColor);
      const spacing = Math.max(1.2, stroke.size * 0.11) * ecoMult;
      const dabs = resampleByDistance(curvePts, spacing);
      for (let i = 0; i < dabs.length; i++) {
        const pt = dabs[i];
        const p = minRatio >= 0.99 ? 1 : Math.max(0.08, Math.min(1, pt.pressure ?? 1));
        const r = Math.max(1.8, calcRadius(p, i, dabs.length,pt) * 1.12);
        ctx.save();
        ctx.translate(pt.x, pt.y);
        ctx.rotate(pt.angle);
        ctx.globalAlpha = Math.min(1, stroke.opacity * opacityMultiplier * (0.28 + 0.55 * p));
        ctx.drawImage(tip, -r, -r, r * 2, r * 2);
        ctx.restore();
      }
    } else if (preset === 'sai_marker') {
      // Alcohol Chisel Marker: smooth distance-resampled 45-degree rounded chisel nib
      const spacing = Math.max(1, stroke.size * 0.08) * ecoMult;
      const dabs = resampleByDistance(curvePts, spacing);
      ctx.globalAlpha = Math.min(1, stroke.opacity * opacityMultiplier * 0.35);
      for (let i = 0; i < dabs.length; i++) {
        const pt = dabs[i];
        const p = minRatio >= 0.99 ? 1 : Math.max(0.2, Math.min(1, pt.pressure ?? 1));
        const r = Math.max(1.5, calcRadius(p, i, dabs.length,pt));
        ctx.save();
        ctx.translate(pt.x, pt.y);
        ctx.rotate(-Math.PI / 4);
        ctx.beginPath();
        ctx.ellipse(0, 0, r * 1.25, r * 0.36, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    } else if (preset === 'sai_binary') {
      // Crisp Binary Eraser / Pen fallback (round pixel-circle stamps, zero anti-aliasing)
      const sz = Math.max(1, Math.round(stroke.size));
      const stamp = sz > 1 ? getBinaryCircleStamp(sz, tipColor) : null;
      const half = sz / 2;
      const dabs = resampleByDistance(curvePts, Math.max(0.75, Math.min(1.5, sz * 0.22)));
      ctx.imageSmoothingEnabled = false;
      for (const pt of dabs) {
        if(stroke.pressureMapping)ctx.globalAlpha=baseOp*inkPressure(stroke,pt.pressure??1,1,pt);
        if (stamp) {
          ctx.drawImage(stamp, Math.round(pt.x - half), Math.round(pt.y - half));
        } else {
          ctx.fillRect(Math.round(pt.x), Math.round(pt.y), 1, 1);
        }
      }
    } else if (preset === 'sai_opacity_pen') {
      // Crisp Hard-Edge Value/Opacity Pen (PaintTool SAI style):
      // Fixed clean width, pen pressure controls opacity/value with ZERO internal compounding,
      // ZERO polka-dots, and crisp hard edges! Passing another stroke over it glazes/darkens cleanly!
      const r = Math.max(0.75, stroke.size / 2);
      const baseOp = stroke.opacity * opacityMultiplier;
      const dabs = resampleByDistance(curvePts, Math.max(1.2, r * 0.35) * ecoMult);
      if (dabs.length === 0) {
        // nothing
      } else {
        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        for (const pt of dabs) {
          if (pt.x < minX) minX = pt.x;
          if (pt.y < minY) minY = pt.y;
          if (pt.x > maxX) maxX = pt.x;
          if (pt.y > maxY) maxY = pt.y;
        }
        const pad = Math.ceil(r * 1.9) + 12;
        const bx = Math.floor(minX - pad);
        const by = Math.floor(minY - pad);
        const bw = Math.max(4, Math.ceil(maxX - minX + pad * 2));
        const bh = Math.max(4, Math.ceil(maxY - minY + pad * 2));
        const scratch = bw <= 3072 && bh <= 3072 ? getSketchScratch(bw, bh) : null;

        if (scratch) {
          const sctx = scratch.ctx;
          sctx.clearRect(0, 0, bw, bh);
          sctx.save();
          sctx.translate(-bx, -by);

          if (!stroke.pressureMapping && (minRatio >= 0.99 || stroke.tool === 'eraser')) {
            // Uniform hard-edge opacity across entire stroke (single crisp pass!)
            sctx.fillStyle = tipColor;
            sctx.strokeStyle = tipColor;
            sctx.lineWidth = r * 2;
            sctx.lineCap = 'round';
            sctx.lineJoin = 'round';
            sctx.globalAlpha = 1;
            sctx.beginPath();
            if (dabs.length === 1) {
              sctx.arc(dabs[0].x, dabs[0].y, r, 0, Math.PI * 2);
              sctx.fill();
            } else {
              sctx.moveTo(dabs[0].x, dabs[0].y);
              for (let i = 1; i < dabs.length; i++) sctx.lineTo(dabs[i].x, dabs[i].y);
              sctx.stroke();
            }
            sctx.restore();
            ctx.globalAlpha = baseOp;
            ctx.drawImage(scratch.canvas, 0, 0, bw, bh, bx, by, bw, bh);
          } else {
            // PaintTool SAI-grade Hard-Edge Value/Opacity Pen:
            // 1) Draw silky pressure-opacity gradient field across 32 tiers into canvas B (blurred gently to remove ALL circular step bands!)
            // 2) Mask strictly with the 100% razor-sharp hard-edge stroke silhouette from canvas A -> ZERO coin rings & 100% crisp edge!
            const maskBuf = getReusableCanvas('A', bw, bh);
            const gradBuf = getReusableCanvas('B', bw, bh);
            const BUCKETS = 32;
            const segBuckets: Array<Array<{ x0: number; y0: number; x1: number; y1: number }>> = Array.from(
              { length: BUCKETS },
              () => []
            );
            const alphaBucketOf = (pressure?: number, point=dabs[0]) => {
              const p = Math.max(0.03, Math.min(1, pressure ?? 1));
              const targetAlpha = Math.min(1, baseOp * inkPressure(stroke,p,(minRatio + (1 - minRatio) * Math.pow(p, 1.3)),point));
              return Math.max(0, Math.min(BUCKETS - 1, Math.round(targetAlpha * (BUCKETS - 1))));
            };
            if (dabs.length === 1) {
              const bi = alphaBucketOf(dabs[0].pressure);
              segBuckets[bi].push({ x0: dabs[0].x, y0: dabs[0].y, x1: dabs[0].x, y1: dabs[0].y });
            } else {
              for (let i = 0; i < dabs.length - 1; i++) {
                const a = dabs[i];
                const b = dabs[i + 1];
                const bi = alphaBucketOf(((a.pressure ?? 1) + (b.pressure ?? 1)) * 0.5,b);
                segBuckets[bi].push({ x0: a.x, y0: a.y, x1: b.x, y1: b.y });
              }
            }

            // Build smooth opacity field on sctx (slightly over-expanded so blur never softens outer edge)
            const overW = r * 2 + Math.min(16, Math.max(4, r * 0.8));
            sctx.strokeStyle = tipColor;
            sctx.fillStyle = tipColor;
            sctx.lineWidth = overW;
            sctx.lineCap = 'round';
            sctx.lineJoin = 'round';
            for (let b = 0; b < BUCKETS; b++) {
              const segs = segBuckets[b];
              if (segs.length === 0) continue;
              const bucketAlpha = (b + 1) / BUCKETS;
              sctx.beginPath();
              for (let i = 0; i < segs.length; i++) {
                const seg = segs[i];
                if (seg.x0 === seg.x1 && seg.y0 === seg.y1) {
                  sctx.moveTo(seg.x0 + 0.01, seg.y0);
                  sctx.lineTo(seg.x0, seg.y0);
                } else {
                  sctx.moveTo(seg.x0, seg.y0);
                  sctx.lineTo(seg.x1, seg.y1);
                }
              }
              sctx.globalCompositeOperation = 'destination-out';
              sctx.globalAlpha = 1;
              sctx.stroke();
              sctx.globalCompositeOperation = 'source-over';
              sctx.globalAlpha = bucketAlpha;
              sctx.stroke();
            }
            sctx.restore();

            if (maskBuf && gradBuf) {
              const { canvas: maskC, ctx: mctx } = maskBuf;
              const { canvas: gradC, ctx: gctx } = gradBuf;
              // 1) Razor-sharp hard-edge stroke silhouette
              mctx.save();
              mctx.translate(-bx, -by);
              mctx.fillStyle = '#000000';
              mctx.strokeStyle = '#000000';
              mctx.lineWidth = r * 2;
              mctx.lineCap = 'round';
              mctx.lineJoin = 'round';
              mctx.beginPath();
              if (dabs.length === 1) {
                mctx.arc(dabs[0].x, dabs[0].y, r, 0, Math.PI * 2);
                mctx.fill();
              } else {
                mctx.moveTo(dabs[0].x, dabs[0].y);
                for (let i = 1; i < dabs.length; i++) mctx.lineTo(dabs[i].x, dabs[i].y);
                mctx.stroke();
              }
              mctx.restore();

              // 2) Smoothly melt tier boundaries inside gradC, then clip hard with maskC!
              const blurPx = Math.max(2, Math.min(12, r * 0.45));
              gctx.filter = `blur(${blurPx.toFixed(1)}px)`;
              gctx.drawImage(scratch.canvas, 0, 0, bw, bh, 0, 0, bw, bh);
              gctx.filter = 'none';
              gctx.globalCompositeOperation = 'destination-in';
              gctx.drawImage(maskC, 0, 0);
              gctx.globalCompositeOperation = 'source-over';

              ctx.globalAlpha = 1;
              ctx.drawImage(gradC, 0, 0, bw, bh, bx, by, bw, bh);
            } else {
              ctx.globalAlpha = 1;
              ctx.drawImage(scratch.canvas, 0, 0, bw, bh, bx, by, bw, bh);
            }
          }
        } else {
          // Fallback for giant >3072px stroke
          ctx.globalAlpha = baseOp;
          ctx.lineWidth = r * 2;
          ctx.beginPath();
          ctx.moveTo(dabs[0].x, dabs[0].y);
          for (let i = 1; i < dabs.length; i++) ctx.lineTo(dabs[i].x, dabs[i].y);
          ctx.stroke();
        }
      }
    } else if (preset === 'sketch_graphite' || preset === 'sai_pencil') {
      // Authentic Textured Graphite / 2B Pencil: paper-grain dabs with pressure-to-opacity & subtle rotation
      const isGraphite = preset === 'sketch_graphite';
      const tip = getProceduralTip(isGraphite ? 'graphite' : 'pencil', tipColor);
      const spacing = Math.max(1, stroke.size * (isGraphite ? 0.14 : 0.12)) * ecoMult;
      const dabs = resampleByDistance(curvePts, spacing);
      for (let i = 0; i < dabs.length; i++) {
        const pt = dabs[i];
        const p = minRatio >= 0.99 ? 1 : Math.max(0.05, Math.min(1, pt.pressure ?? 1));
        const r = Math.max(1.2, calcRadius(p, i, dabs.length,pt) * (isGraphite ? 1.18 : 1.05));
        const rot = hash2d(i, Math.round(pt.x)) * Math.PI * 2;
        ctx.save();
        ctx.translate(pt.x, pt.y);
        ctx.rotate(rot);
        ctx.globalAlpha = Math.min(
          1,
          stroke.opacity * opacityMultiplier * (isGraphite ? 0.22 + 0.72 * p : 0.3 + 0.68 * p)
        );
        ctx.drawImage(tip, -r, -r, r * 2, r * 2);
        ctx.restore();
      }
    } else {
      // G-Pen, InkPen, and Hard Eraser: Exact Circle-Envelope Capsules!
      // When opacity < 1, render at alpha=1 onto reusable tight scratch canvas and composite ONCE (zero overlap seams!)
      if (baseOp < 0.99 && stroke.tool !== 'eraser' && curvePts.length > 0) {
        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        for (const pt of curvePts) {
          if (pt.x < minX) minX = pt.x;
          if (pt.y < minY) minY = pt.y;
          if (pt.x > maxX) maxX = pt.x;
          if (pt.y > maxY) maxY = pt.y;
        }
        const pad = Math.ceil(stroke.size) + 6;
        const bx = Math.floor(minX - pad);
        const by = Math.floor(minY - pad);
        const bw = Math.max(4, Math.ceil(maxX - minX + pad * 2));
        const bh = Math.max(4, Math.ceil(maxY - minY + pad * 2));
        const scratch = bw <= 3072 && bh <= 3072 ? getSketchScratch(bw, bh) : null;
        if (scratch) {
          const sctx = scratch.ctx;
          sctx.clearRect(0, 0, bw, bh);
          sctx.save();
          sctx.translate(-bx, -by);
          sctx.fillStyle = tipColor;
          sctx.globalAlpha = 1;
          renderVariableWidthRibbon(sctx, curvePts, calcRadius);
          sctx.restore();
          ctx.globalAlpha = baseOp;
          ctx.drawImage(scratch.canvas, 0, 0, bw, bh, bx, by, bw, bh);
          return;
        }
      }
      renderVariableWidthRibbon(ctx, curvePts, calcRadius);
    }
  } else if (stroke.tool === 'line' && pts.length >= 2) {
    const start = pts[0];
    const end = pts[pts.length - 1];
    ctx.beginPath();
    ctx.moveTo(start.x, start.y);
    ctx.lineTo(end.x, end.y);
    ctx.stroke();
  } else if (stroke.tool === 'rectangle' && pts.length >= 2) {
    const start = pts[0];
    const end = pts[pts.length - 1];
    const x = Math.min(start.x, end.x);
    const y = Math.min(start.y, end.y);
    const w = Math.abs(end.x - start.x);
    const h = Math.abs(end.y - start.y);
    if (stroke.filled) {
      ctx.fillRect(x, y, w, h);
    } else {
      ctx.strokeRect(x, y, w, h);
    }
  } else if (stroke.tool === 'ellipse' && pts.length >= 2) {
    const start = pts[0];
    const end = pts[pts.length - 1];
    const cx = (start.x + end.x) / 2;
    const cy = (start.y + end.y) / 2;
    const rx = Math.abs(end.x - start.x) / 2;
    const ry = Math.abs(end.y - start.y) / 2;
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
    if (stroke.filled) {
      ctx.fill();
    } else {
      ctx.stroke();
    }
  } else if (stroke.tool === 'polygon' && pts.length >= 2) {
    const start = pts[0];
    const end = pts[pts.length - 1];
    const cx = (start.x + end.x) / 2;
    const cy = (start.y + end.y) / 2;
    const rx = Math.abs(end.x - start.x) / 2;
    const ry = Math.abs(end.y - start.y) / 2;
    const sides = Math.max(3, Math.min(16, Math.round(stroke.polygonSides || 6)));
    if (rx > 0.5 || ry > 0.5) {
      ctx.beginPath();
      for (let i = 0; i < sides; i++) {
        const ang = -Math.PI / 2 + (i * Math.PI * 2) / sides;
        const px = cx + Math.cos(ang) * rx;
        const py = cy + Math.sin(ang) * ry;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      if (stroke.filled) {
        ctx.fill();
      } else {
        ctx.stroke();
      }
    }
  } else if (stroke.tool === 'star' && pts.length >= 2) {
    const start = pts[0];
    const end = pts[pts.length - 1];
    const cx = (start.x + end.x) / 2;
    const cy = (start.y + end.y) / 2;
    const rx = Math.abs(end.x - start.x) / 2;
    const ry = Math.abs(end.y - start.y) / 2;
    const spikes = Math.max(4, Math.min(16, Math.round(stroke.polygonSides || 5)));
    const innerRatio = 0.42;
    if (rx > 0.5 || ry > 0.5) {
      ctx.beginPath();
      for (let i = 0; i < spikes * 2; i++) {
        const ang = -Math.PI / 2 + (i * Math.PI) / spikes;
        const mul = i % 2 === 0 ? 1 : innerRatio;
        const px = cx + Math.cos(ang) * rx * mul;
        const py = cy + Math.sin(ang) * ry * mul;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      if (stroke.filled) {
        ctx.fill();
      } else {
        ctx.stroke();
      }
    }
  } else if (stroke.tool === 'arrow' && pts.length >= 2) {
    const start = pts[0];
    const end = pts[pts.length - 1];
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    const dist = Math.hypot(dx, dy);
    if (dist > 1) {
      const ang = Math.atan2(dy, dx);
      const headLen = Math.min(dist * 0.45, Math.max(14, stroke.size * 3.2));
      const headAngle = Math.PI / 6.5;
      const leftX = end.x - headLen * Math.cos(ang - headAngle);
      const leftY = end.y - headLen * Math.sin(ang - headAngle);
      const rightX = end.x - headLen * Math.cos(ang + headAngle);
      const rightY = end.y - headLen * Math.sin(ang + headAngle);
      const shaftEndX = stroke.filled ? end.x - headLen * 0.72 * Math.cos(ang) : end.x;
      const shaftEndY = stroke.filled ? end.y - headLen * 0.72 * Math.sin(ang) : end.y;
      ctx.beginPath();
      ctx.moveTo(start.x, start.y);
      ctx.lineTo(shaftEndX, shaftEndY);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(end.x, end.y);
      ctx.lineTo(leftX, leftY);
      if (stroke.filled) {
        ctx.lineTo(rightX, rightY);
        ctx.closePath();
        ctx.fill();
      } else {
        ctx.moveTo(end.x, end.y);
        ctx.lineTo(rightX, rightY);
        ctx.stroke();
      }
    }
  } else if (stroke.tool === 'image' && stroke.imageDataUrl) {
    const img = getCachedImage(stroke.imageDataUrl);
    if (img.complete && img.naturalWidth > 0) {
      // Optional Onion-Skin tinting for image strokes (Paint Bucket fills, cutouts, etc.)
      let drawSource: CanvasImageSource = img;
      if (tintColor) {
        const tw = img.naturalWidth;
        const th = img.naturalHeight;
        const tintBuf = getOnionTintCanvas(tw, th);
        if (tintBuf) {
          tintBuf.ctx.drawImage(img, 0, 0);
          tintBuf.ctx.globalCompositeOperation = 'source-in';
          tintBuf.ctx.fillStyle = tintColor;
          tintBuf.ctx.fillRect(0, 0, tw, th);
          drawSource = tintBuf.canvas;
        }
      } else if (
        (stroke.hsvFilters && stroke.hsvFilters.length > 0) ||
        stroke.hsvFilter ||
        (stroke.levelsFilters && stroke.levelsFilters.length > 0)
      ) {
        const hsvSteps =
          stroke.hsvFilters && stroke.hsvFilters.length > 0
            ? stroke.hsvFilters
            : stroke.hsvFilter
              ? [stroke.hsvFilter]
              : [];
        const lvlSteps = stroke.levelsFilters || [];
        if (hsvSteps.length > 0 || lvlSteps.length > 0) {
          drawSource = getFilteredImage(img, hsvSteps, lvlSteps);
        }
      }
      if (stroke.imageQuad) {
        // Exact quad rendering (supports rotation, flip H/V, skew, and 4-corner perspective!)
        const { tl, tr, br, bl } = stroke.imageQuad;
        const sw = img.naturalWidth;
        const sh = img.naturalHeight;
        // Check if quad is affine (parallelogram: tl + br ≈ tr + bl) -> single exact affine transform (zero seam!)
        const affineErr =
          Math.hypot(tl.x + br.x - (tr.x + bl.x), tl.y + br.y - (tr.y + bl.y));
        if (affineErr < 0.75) {
          ctx.save();
          ctx.transform(
            (tr.x - tl.x) / sw,
            (tr.y - tl.y) / sw,
            (bl.x - tl.x) / sh,
            (bl.y - tl.y) / sh,
            tl.x,
            tl.y
          );
          ctx.drawImage(drawSource, 0, 0, sw, sh);
          ctx.restore();
        } else {
          // Perspective / non-affine quad: 4x4 bilinear patch grid with 0.5px outward seam expansion
          const N = 4;
          const bilerp = (u: number, v: number) => ({
            x:
              (1 - u) * (1 - v) * tl.x +
              u * (1 - v) * tr.x +
              u * v * br.x +
              (1 - u) * v * bl.x,
            y:
              (1 - u) * (1 - v) * tl.y +
              u * (1 - v) * tr.y +
              u * v * br.y +
              (1 - u) * v * bl.y
          });
          const expandPt = (p: { x: number; y: number }, cx: number, cy: number, px = 0.5) => {
            const dx = p.x - cx;
            const dy = p.y - cy;
            const len = Math.hypot(dx, dy) || 1;
            return { x: p.x + (dx / len) * px, y: p.y + (dy / len) * px };
          };
          const drawTri = (
            u0: number, v0: number, u1: number, v1: number, u2: number, v2: number,
            p0: { x: number; y: number }, p1: { x: number; y: number }, p2: { x: number; y: number }
          ) => {
            const x0 = u0 * sw, y0 = v0 * sh;
            const x1 = u1 * sw, y1 = v1 * sh;
            const x2 = u2 * sw, y2 = v2 * sh;
            const denom = x0 * (y1 - y2) - y0 * (x1 - x2) + (x1 * y2 - x2 * y1);
            if (Math.abs(denom) < 1e-4) return;
            const a = (p0.x * (y1 - y2) - y0 * (p1.x - p2.x) + (p1.x * y2 - p2.x * y1)) / denom;
            const b = (p0.y * (y1 - y2) - y0 * (p1.y - p2.y) + (p1.y * y2 - p2.y * y1)) / denom;
            const c = (x0 * (p1.x - p2.x) - p0.x * (x1 - x2) + (x1 * p2.x - x2 * p1.x)) / denom;
            const d = (x0 * (p1.y - p2.y) - p0.y * (x1 - x2) + (x1 * p2.y - x2 * p1.y)) / denom;
            const e = (x0 * (y1 * p2.x - y2 * p1.x) - y0 * (x1 * p2.x - x2 * p1.x) + p0.x * (x1 * y2 - x2 * y1)) / denom;
            const f = (x0 * (y1 * p2.y - y2 * p1.y) - y0 * (x1 * p2.y - x2 * p1.y) + p0.y * (x1 * y2 - x2 * y1)) / denom;

            const mcx = (p0.x + p1.x + p2.x) / 3;
            const mcy = (p0.y + p1.y + p2.y) / 3;
            const ep0 = expandPt(p0, mcx, mcy);
            const ep1 = expandPt(p1, mcx, mcy);
            const ep2 = expandPt(p2, mcx, mcy);

            ctx.save();
            ctx.beginPath();
            ctx.moveTo(ep0.x, ep0.y);
            ctx.lineTo(ep1.x, ep1.y);
            ctx.lineTo(ep2.x, ep2.y);
            ctx.closePath();
            ctx.clip();
            ctx.transform(a, b, c, d, e, f);
            ctx.drawImage(drawSource, 0, 0, sw, sh);
            ctx.restore();
          };
          for (let gy = 0; gy < N; gy++) {
            for (let gx = 0; gx < N; gx++) {
              const u0 = gx / N, u1 = (gx + 1) / N;
              const v0 = gy / N, v1 = (gy + 1) / N;
              const p00 = bilerp(u0, v0);
              const p10 = bilerp(u1, v0);
              const p11 = bilerp(u1, v1);
              const p01 = bilerp(u0, v1);
              drawTri(u0, v0, u1, v0, u1, v1, p00, p10, p11);
              drawTri(u0, v0, u1, v1, u0, v1, p00, p11, p01);
            }
          }
        }
      } else {
        ctx.drawImage(
          drawSource,
          stroke.imageX ?? 0,
          stroke.imageY ?? 0,
          stroke.imageW ?? img.naturalWidth,
          stroke.imageH ?? img.naturalHeight
        );
      }
    }
  } else if (stroke.tool === 'text' && stroke.text && pts.length >= 1) {
    const fSize = stroke.fontSize || 48;
    const fWeight = stroke.fontBold ? 'bold' : 'normal';
    const fStyle = stroke.fontItalic ? 'italic' : 'normal';
    const fFamily = stroke.fontFamily || 'Segoe UI';
    ctx.font = `${fStyle} ${fWeight} ${fSize}px "${fFamily}", sans-serif`;
    ctx.textBaseline = 'top';
    const lines = stroke.text.split(/\r?\n/);
    const lineHeight = fSize * 1.2;
    for (let i = 0; i < lines.length; i++) {
      ctx.fillText(lines[i], pts[0].x, pts[0].y + i * lineHeight);
    }
  } else if (stroke.tool === 'gradient' && pts.length >= 2) {
    const p0 = pts[0];
    const p1 = pts[pts.length - 1];
    const cw = ctx.canvas?.width || 4096;
    const ch = ctx.canvas?.height || 4096;
    const dist = Math.max(1, Math.hypot(p1.x - p0.x, p1.y - p0.y));
    const grad =
      stroke.gradientMode === 'radial'
        ? ctx.createRadialGradient(p0.x, p0.y, 0, p0.x, p0.y, dist)
        : ctx.createLinearGradient(p0.x, p0.y, p1.x, p1.y);
    grad.addColorStop(0, activeColor);
    if (stroke.gradientToTransparent || tintColor) {
      grad.addColorStop(1, hexToRgbaZero(activeColor));
    } else {
      grad.addColorStop(1, stroke.secondaryColor || '#ffffff');
    }
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, cw, ch);
  } else if ((stroke.tool === 'fill' || stroke.tool === 'erase_poly') && pts.length >= 3) {
    const allPolys = stroke.extraPolys && stroke.extraPolys.length > 0 ? [pts, ...stroke.extraPolys] : [pts];
    ctx.beginPath();
    if (stroke.inverted) {
      ctx.rect(-10000, -10000, 20000, 20000);
    }
    for (const poly of allPolys) {
      if (poly.length < 3) continue;
      ctx.moveTo(poly[0].x, poly[0].y);
      for (let i = 1; i < poly.length; i++) {
        ctx.lineTo(poly[i].x, poly[i].y);
      }
      ctx.closePath();
    }
    ctx.fill(stroke.inverted || allPolys.length > 1 ? 'evenodd' : 'nonzero');
  } else if (stroke.tool === 'fill' && pts.length >= 1) {
    ctx.beginPath();
    ctx.arc(pts[0].x, pts[0].y, stroke.size * 6, 0, Math.PI * 2);
    ctx.fill();
  }

  } finally {
    ctx.restore();
  }
}

// Module-level reusable scratch canvases for renderFrameToCanvas (eliminates 300-600 VRAM canvas leaks per export!)
type ScratchSlot = 'layer' | 'group' | 'blend' | 'content' | 'mask';
const scratchCanvases: Partial<Record<ScratchSlot, HTMLCanvasElement>> = {};

function ensureRfScratch(
  slot: ScratchSlot,
  w: number,
  h: number
): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } | null {
  const c = scratchCanvases[slot] ??= document.createElement('canvas');
  if (c.width !== w || c.height !== h) {
    c.width = w;
    c.height = h;
  }
  const ctx = c.getContext('2d');
  return ctx ? { canvas: c, ctx } : null;
}

// Sample the source directly, independent of visibility, stack order and other masks.
export function withLayerMasks<T extends DrawingLayer>(
  layers: T[],
  width: number,
  height: number,
  draw: (ctx: CanvasRenderingContext2D, layer: T, op: GlobalCompositeOperation, asMask: boolean) => boolean | void
) {
  return (ctx: CanvasRenderingContext2D, layer: T, op: GlobalCompositeOperation) => {
    const id = layer.maskLayerId;
    const source = layer.type === 'drawing' && id && id !== layer.id
      ? layers.find(l => l.id === id && l.type === 'drawing')
      : undefined;
    if (!source) return draw(ctx, layer, op, false);

    const content = ensureRfScratch('content', width, height);
    const mask = ensureRfScratch('mask', width, height);
    if (!content || !mask) return false;
    content.ctx.clearRect(0, 0, width, height);
    if (draw(content.ctx, layer, 'source-over', false) === false) return false;
    mask.ctx.clearRect(0, 0, width, height);
    draw(mask.ctx, source, 'source-over', true);
    content.ctx.save();
    content.ctx.globalCompositeOperation = 'destination-in';
    content.ctx.drawImage(mask.canvas, 0, 0);
    content.ctx.restore();
    ctx.save();
    ctx.globalCompositeOperation = op;
    ctx.drawImage(content.canvas, 0, 0);
    ctx.restore();
    return true;
  };
}

// Only the most recent rasterization can own the shared scratch surface.
// No additional full-resolution bitmap is retained.
export interface CaptureRaster {
  strokes?: readonly Stroke[];
  eco?: boolean;
}
let scratchOwner: CaptureRaster | undefined;

export function renderFrameToCanvas(
  canvas: HTMLCanvasElement,
  layers: DrawingLayer[],
  frame: number,
  width: number,
  height: number,
  bgColor: string | null = '#ffffff',
  useCamera = true,
  postProcess?: PostProcessSettings | null,
  captureRaster?: CaptureRaster
) {
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  ctx.clearRect(0, 0, width, height);
  if (bgColor) {
    ctx.fillStyle = bgColor;
    ctx.fillRect(0, 0, width, height);
  }

  // Apply 2D Camera layer transform if present, visible, and enabled!
  const camLayer = useCamera ? getActiveCameraLayer(layers) : null;
  const hasCam = Boolean(camLayer);
  if (hasCam && camLayer) {
    const cam = getInterpolatedCamera(camLayer, frame);
    ctx.save();
    applyCameraTransformToCtx(ctx, cam, width, height);
  }

  // Group clipping masks with their base layer BEFORE visibility filtering so hiding a base hides its clipped children cleanly!
  const drawingStack = [...layers].reverse().filter((l) => l.type === 'drawing');
  if (scratchCanvases.layer?.width !== width || scratchCanvases.layer.height !== height) {
    scratchOwner = undefined;
  }
  const layerScratch = ensureRfScratch('layer', width, height);
  if (!layerScratch) return;
  const { canvas: layerCanvas, ctx: lctx } = layerScratch;

  const drawRawLayer = (
    targetCtx: CanvasRenderingContext2D,
    layer: DrawingLayer,
    compositeOp: GlobalCompositeOperation
  ) => {
    const strokes = getEffectiveFrameStrokes(layer, frame);
    if (strokes.length === 0) return false;
    const previous = captureRaster && scratchOwner === captureRaster && captureRaster.eco === globalEcoMode
      ? captureRaster.strokes : undefined;
    scratchOwner = undefined;
    // Only extend an immutable prefix. Undo, replacements, loaded images,
    // font changes and other consumers of the scratch surface force a repaint.
    const append = previous && strokes.length > previous.length &&
      previous.every((stroke, index) => strokes[index] === stroke);
    if (!append) lctx.clearRect(0, 0, width, height);
    for (let i = append ? previous.length : 0; i < strokes.length; i++) {
      renderStroke(lctx, strokes[i]);
    }
    if (captureRaster && lineSutImg.complete && sketchSutImg.complete && sketchPaperImg.complete &&
        strokes.every(st => st.tool === 'brush' || st.tool === 'eraser' || st.tool === 'pencil')) {
      captureRaster.strokes = strokes;
      captureRaster.eco = globalEcoMode;
      scratchOwner = captureRaster;
    }
    const kf = getInterpolatedLayerTransform(layer, frame);
    targetCtx.save();
    targetCtx.globalAlpha = getLayerEffectiveOpacity(layer, layers, frame);
    targetCtx.globalCompositeOperation = compositeOp;
    if (layer.effects) {
      const filters: string[] = [];
      if (layer.effects.blur > 0) filters.push(`blur(${layer.effects.blur}px)`);
      if (layer.effects.glow > 0) {
        filters.push(`drop-shadow(0 0 ${layer.effects.glow}px ${layer.effects.glowColor})`);
      }
      if (layer.effects.dropShadow) {
        filters.push('drop-shadow(6px 6px 8px rgba(0,0,0,0.45))');
      }
      if (filters.length > 0) targetCtx.filter = filters.join(' ');
    }
    targetCtx.translate(width / 2 + kf.x, height / 2 + kf.y);
    targetCtx.rotate((kf.rotation * Math.PI) / 180);
    targetCtx.scale(kf.scale, kf.scale);
    targetCtx.drawImage(layerCanvas, -width / 2, -height / 2);
    targetCtx.restore();
    return true;
  };

  const drawTransformedLayer = withLayerMasks(layers, width, height, drawRawLayer);
  for (let i = 0; i < drawingStack.length; i++) {
    const layer = drawingStack[i];
    // Orphan clippingMask at very bottom has no base -> skip
    if (layer.clippingMask) continue;

    // Collect consecutive clippingMask children directly above this base layer
    let j = i + 1;
    while (j < drawingStack.length && drawingStack[j].clippingMask) j++;

    const baseVisible = isLayerEffectivelyVisible(layer, layers);
    if (!baseVisible) {
      i = j - 1;
      continue;
    }

    const visibleChildren: DrawingLayer[] = [];
    for (let k = i + 1; k < j; k++) {
      if (isLayerEffectivelyVisible(drawingStack[k], layers)) {
        visibleChildren.push(drawingStack[k]);
      }
    }

    if (visibleChildren.length === 0) {
      drawTransformedLayer(ctx, layer, layer.blendMode || 'source-over');
    } else {
      const groupScratch = ensureRfScratch('group', width, height);
      if (groupScratch) {
        const { canvas: groupCanvas, ctx: gctx } = groupScratch;
        gctx.clearRect(0, 0, width, height);
        const drewBase = drawTransformedLayer(gctx, layer, 'source-over');
        if (drewBase) {
          for (const child of visibleChildren) {
            const childBlend = child.blendMode || 'source-over';
            if (childBlend === 'source-over') {
              drawTransformedLayer(gctx, child, 'source-atop');
            } else {
              // Preserve Multiply/Screen/Overlay blend modes while clipping strictly to base alpha!
              const blendScratch = ensureRfScratch('blend', width, height);
              if (blendScratch) {
                const { canvas: blendCanvas, ctx: bctx } = blendScratch;
                bctx.clearRect(0, 0, width, height);
                bctx.globalCompositeOperation = 'source-over';
                bctx.drawImage(groupCanvas, 0, 0);
                drawTransformedLayer(bctx, child, childBlend);
                bctx.globalCompositeOperation = 'destination-in';
                bctx.drawImage(groupCanvas, 0, 0);
                bctx.globalCompositeOperation = 'source-over';
                gctx.clearRect(0, 0, width, height);
                gctx.drawImage(blendCanvas, 0, 0);
              } else {
                drawTransformedLayer(gctx, child, 'source-atop');
              }
            }
          }
          ctx.save();
          ctx.globalCompositeOperation = layer.blendMode || 'source-over';
          ctx.drawImage(groupCanvas, 0, 0);
          ctx.restore();
        }
      }
      i = j - 1;
    }
  }
  if (hasCam) {
    ctx.restore();
  }
  if (postProcess && hasActivePostProcess(postProcess)) {
    applyPostProcessToCanvas(canvas, postProcess);
  }
}

