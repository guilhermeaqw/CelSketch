import { inkPressure } from './pressureInk';
import { type Stroke } from '../types/harmony';
import { resampleByDistance } from './brushGeometry';
import { getReusableCanvas, getSketchScratch } from './brushSurfaces';

export function paintOpacityPen(ctx:CanvasRenderingContext2D, stroke:Stroke, curvePts:Stroke["points"], ecoMult:number, opacityMultiplier:number, minRatio:number,tipColor:string){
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
}
