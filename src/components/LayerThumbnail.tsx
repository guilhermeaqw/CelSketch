import { isDirectStrokeAppend } from '../store/historyBudget';
import { thumbnailSource } from '../utils/layerHistoryCache';
import { viewportLayer } from './canvas/infiniteView';
import { SlidersHorizontal } from 'lucide-react';
import './LayerThumbnail.css';
import { memo, useEffect, useMemo, useRef } from 'react';
import { useHarmonyStore, type HarmonyState } from '../store/useHarmonyStore';
import type { DrawingLayer, Stroke } from '../types/harmony';
import { renderStroke } from '../utils/canvasRenderer';
import { getEffectiveCelSourceFrame, indexFrames } from '../utils/frameIndex';
import { getCachedImage } from '../utils/layerResolver';

function sameRow(a: DrawingLayer, b: DrawingLayer, timeline: boolean) {
  if (a === b) return true;
  const keys = Object.keys(a) as (keyof DrawingLayer)[];
  if (keys.length !== Object.keys(b).length ||
      keys.some(key => key !== 'frames' && (!(key in b) || !Object.is(a[key], b[key])))) return false;
  if (!timeline || a.frames === b.frames) return true;

  // Exposures distinguish absent, blank and drawn cels, never individual marks.
  const before = indexFrames(a.frames);
  const after = indexFrames(b.frames);
  return before.starts.length === after.starts.length && before.drawn.length === after.drawn.length &&
    before.starts.every((frame, i) => frame === after.starts[i]) &&
    before.drawn.every((frame, i) => frame === after.drawn[i]);
}

// Row snapshots are for panel controls only. Pixel consumers subscribe independently.
export function usePanelLayers(panel: 'layers' | 'timeline') {
  const select = useMemo(() => {
    let seen: DrawingLayer[] | undefined;
    let rows: DrawingLayer[] = [];
    return ({ layers }: { layers: DrawingLayer[] }) => {
      if (layers === seen) return rows;
      const previous = seen;
      if (!previous || previous.length !== layers.length ||
          layers.some((layer, i) => !sameRow(layer, previous[i], panel === 'timeline'))) {
        rows = layers;
      }
      seen = layers;
      return rows;
    };
  }, [panel]);
  return useHarmonyStore(select);
}

// One lookup table per immutable stack, shared by the visible thumbnails.
const byId = new WeakMap<DrawingLayer[], Map<string, DrawingLayer>>();
function currentLayer(layers: DrawingLayer[], id: string) {
  let index = byId.get(layers);
  if (!index) {
    index = new Map(layers.map(layer => [layer.id, layer]));
    byId.set(layers, index);
  }
  return index.get(id);
}

export const LayerThumbnail = memo(function LayerThumbnail({ layer }: { layer: DrawingLayer }) {
  if (layer.adjustment) {
    return <span className="adjustment-thumbnail" role="img" aria-label="Camada de ajuste">
      <SlidersHorizontal aria-hidden="true" />
    </span>;
  }
  return <DrawingThumbnail layer={layer} />;
});

// Expanding a folder can mount many canvases together. Unobserve only the
// departing canvas so queued intersections for sibling rows stay intact.
const visibility = new WeakMap<Element, (visible: boolean) => void>();
let thumbnailObserver: IntersectionObserver | undefined;

// A single downscale from a 10K bitmap can exceed the stroke loop's time
// budget. Share one FIFO across panels and put continuations at the tail.
const largeQueue = new Set<() => void>();
let largeFrame: number | null = null;
function scheduleLargeFrame() {
  if (largeFrame !== null || !largeQueue.size) return;
  largeFrame = requestAnimationFrame(() => {
    largeFrame = null;
    const next = largeQueue.values().next().value;
    if (!next) return;
    largeQueue.delete(next);
    scheduleLargeFrame();
    next();
  });
}

function DrawingThumbnail({ layer }: { layer: DrawingLayer }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const id = layer.id;

  useEffect(() => {
    const el = canvas.current!;
    // Only pixels change on pen-up. Subscribe while visible and paint the latest
    // immutable stroke list once per frame, without a React render per edit.
    let previous: { strokes: Stroke[]; width: number; height: number; infinite: boolean } | undefined;
    let partial: (NonNullable<typeof previous> & { next: number }) | undefined;
    let unsubscribe: (() => void) | undefined;
    let request: number | null = null;
    let deferred: number | undefined;
    let deferredFor: Stroke[] | undefined;
    const pending = new Set<HTMLImageElement>();
    function detachImages() {
      pending.forEach(img => img.removeEventListener('load', schedule));
      pending.clear();
    }
    function strokesFor(state: HarmonyState) {
      const live = currentLayer(state.layers, id);
      return live?.frames[getEffectiveCelSourceFrame(live, state.currentFrame)];
    }
    const paint = () => {
      request = null;
      if ((globalThis as { __celsketchDrawing?: boolean }).__celsketchDrawing) {
        deferred = window.setTimeout(() => { deferred = undefined; schedule(); }, 100);
        return;
      }
      const ctx = el.getContext('2d');
      if (!ctx) return;
      const state = useHarmonyStore.getState();
      const { canvasWidth: width, canvasHeight: height, infiniteCanvas: infinite } = state;
      const strokes = strokesFor(state);
      const resume = partial && partial.strokes === strokes && partial.width === width &&
        partial.height === height && partial.infinite === infinite && !pending.size ? partial.next : 0;
      partial = undefined;
      const last = previous;
      if (last && last.strokes === strokes && last.width === width && last.height === height &&
          last.infinite === infinite && !ctx.isContextLost?.()) return;
      // Immutable stroke lists allow appending only new marks between edits.
      const append = last && last.width === width && last.height === height && last.infinite === infinite && strokes &&
        (isDirectStrokeAppend(last.strokes, strokes) ||
          (last.strokes.length <= strokes.length && last.strokes.every((st, i) => strokes[i] === st)));
      detachImages();
      if (!append && !resume) ctx.clearRect(0, 0, el.width, el.height);
      previous = undefined;
      if (!strokes?.length || !width || !height) return;
      const scale = Math.min(el.width / width, el.height / height);
      ctx.save();
      ctx.translate((el.width - width * scale) / 2, (el.height - height * scale) / 2);
      ctx.scale(scale, scale);
      ctx.beginPath();
      ctx.rect(0, 0, width, height);
      ctx.clip();
      // A long pressure stroke otherwise builds the entire opacity field twice.
      const live = !resume && !infinite && currentLayer(state.layers, id);
      const source = live && thumbnailSource(id, getEffectiveCelSourceFrame(live, state.currentFrame), strokes, width, height);
      if (source) {
        if (append) ctx.clearRect(0, 0, width, height);
        ctx.drawImage(source, 0, 0);
        ctx.restore();
        previous = { strokes, width, height, infinite };
        return;
      }
      // Pen-up race: the stage paint adopts the live buffer as the cel
      // bitmap within a frame. Rendering a long appended stroke here first
      // would replay it whole into the thumbnail; defer once and take the
      // resident bitmap instead.
      if (append && deferredFor !== strokes &&
          strokes.slice(last.strokes.length).reduce((sum, st) => sum + st.points.length, 0) > 4096) {
        deferredFor = strokes;
        previous = last;
        ctx.restore();
        deferred = window.setTimeout(() => { deferred = undefined; schedule(); }, 60);
        return;
      }
      const view = infinite ? viewportLayer(ctx.getTransform(),width,height,{x:0,y:0,rotation:0,scale:1}) : null;
      // Yield between marks when a scrolled row has no resident bitmap.
      const until = performance.now() + 1;
      for (let i = append ? last.strokes.length : resume; i < strokes.length; i++) {
        const st = strokes[i];
        if (st.tool === 'image' && st.imageDataUrl) {
          const img = getCachedImage(st.imageDataUrl);
          if (!img.complete) {
            pending.add(img);
            img.addEventListener('load', schedule);
            continue;
          }
        }
        if (view) view.paint(ctx,st);
        else renderStroke(ctx, st);
        if (i + 1 < strokes.length && !pending.size && performance.now() >= until) {
          partial = { strokes, width, height, infinite, next: i + 1 };
          ctx.restore();
          schedule();
          return;
        }
      }
      ctx.restore();
      if (!pending.size) previous = { strokes, width, height, infinite };
    };
    function schedule() {
      if (deferred !== undefined || request !== null || largeQueue.has(paint)) return;
      const { canvasWidth, canvasHeight } = useHarmonyStore.getState();
      if (Math.max(canvasWidth, canvasHeight) >= 10000) {
        largeQueue.add(paint);
        scheduleLargeFrame();
      } else {
        request = requestAnimationFrame(paint);
      }
    }
    function stop() {
      unsubscribe?.();
      unsubscribe = undefined;
      if (deferred !== undefined) window.clearTimeout(deferred);
      deferred = undefined;
      if (request !== null) cancelAnimationFrame(request);
      if (largeQueue.delete(paint) && !largeQueue.size && largeFrame !== null) {
        cancelAnimationFrame(largeFrame);
        largeFrame = null;
      }
      request = null;
      detachImages();
    }
    const observer = thumbnailObserver ??= new IntersectionObserver(entries => {
      for (const entry of entries) visibility.get(entry.target)?.(entry.isIntersecting);
    });
    visibility.set(el, visible => {
      if (!visible) {
        stop();
        return;
      }
      if (unsubscribe) return;
      unsubscribe = useHarmonyStore.subscribe((next, prev) => {
        if (deferred !== undefined || request !== null || largeQueue.has(paint)) return;
        if (next.canvasWidth !== prev.canvasWidth || next.canvasHeight !== prev.canvasHeight ||
            next.infiniteCanvas !== prev.infiniteCanvas ||
            ((next.layers !== prev.layers || next.currentFrame !== prev.currentFrame) &&
              strokesFor(next) !== strokesFor(prev))) schedule();
      });
      schedule();
    });
    observer.observe(el);
    return () => {
      visibility.delete(el);
      observer.unobserve(el);
      stop();
    };
  }, [id]);

  return <canvas ref={canvas} width={120} height={72} className="layer-thumbnail" style={layer.background ? { background: "#fff" } : undefined} aria-hidden="true" />;
}
