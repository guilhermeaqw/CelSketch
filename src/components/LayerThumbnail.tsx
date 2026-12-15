import { viewportLayer } from './canvas/infiniteView';
import { SlidersHorizontal } from 'lucide-react';
import './LayerThumbnail.css';
import { memo, useEffect, useRef, useState } from 'react';
import { useHarmonyStore } from '../store/useHarmonyStore';
import type { DrawingLayer, Stroke } from '../types/harmony';
import { renderStroke } from '../utils/canvasRenderer';
import { getEffectiveCelSourceFrame } from '../utils/frameIndex';
import { getCachedImage } from '../utils/layerResolver';

export const LayerThumbnail = memo(function LayerThumbnail({ layer }: { layer: DrawingLayer }) {
  if (layer.adjustment) {
    return <span className="adjustment-thumbnail" role="img" aria-label="Camada de ajuste">
      <SlidersHorizontal aria-hidden="true" />
    </span>;
  }
  return <DrawingThumbnail layer={layer} />;
});

function DrawingThumbnail({ layer }: { layer: DrawingLayer }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const previous = useRef<{ strokes: Stroke[]; width: number; height: number }>();
  const [visible, setVisible] = useState(false);
  const infinite = useHarmonyStore(s=>s.infiniteCanvas);
  const width = useHarmonyStore(s => s.canvasWidth);
  const height = useHarmonyStore(s => s.canvasHeight);
  const strokes = useHarmonyStore(s => layer.frames[getEffectiveCelSourceFrame(layer, s.currentFrame)]);

  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting));
    observer.observe(canvas.current!);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!visible) return;
    const el = canvas.current!;
    const ctx = el.getContext('2d');
    if (!ctx) return;
    const pending = new Set<HTMLImageElement>();
    const paint = () => {
      const last = previous.current;
      // Immutable stroke lists allow appending only new marks between edits.
      const append = last && last.width === width && last.height === height && strokes &&
        last.strokes.length <= strokes.length && last.strokes.every((st, i) => strokes[i] === st);
      if (!append) ctx.clearRect(0, 0, el.width, el.height);
      previous.current = undefined;
      if (!strokes?.length || !width || !height) return;
      const scale = Math.min(el.width / width, el.height / height);
      ctx.save();
      ctx.translate((el.width - width * scale) / 2, (el.height - height * scale) / 2);
      ctx.scale(scale, scale);
      ctx.beginPath();
      ctx.rect(0, 0, width, height);
      ctx.clip();
      const view = infinite ? viewportLayer(ctx.getTransform(),width,height,{x:0,y:0,rotation:0,scale:1}) : null;
      for (let i = append ? last.strokes.length : 0; i < strokes.length; i++) {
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
      }
      ctx.restore();
      if (!pending.size) previous.current = { strokes, width, height };
    };
    let request = 0;
    function schedule() {
      cancelAnimationFrame(request);
      request = requestAnimationFrame(paint);
    }
    schedule();
    return () => {
      cancelAnimationFrame(request);
      pending.forEach(img => img.removeEventListener('load', schedule));
    };
  }, [visible, strokes, width, height, infinite]);

  return <canvas ref={canvas} width={120} height={72} className="layer-thumbnail" style={layer.background ? { background: "#fff" } : undefined} aria-hidden="true" />;
}
