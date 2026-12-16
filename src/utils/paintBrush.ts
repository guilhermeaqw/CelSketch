import { visitStamp } from './stampGeometry';
import { isSmudge } from './brushCatalog';
import { sizePressure, inkPressure, ribbonInk } from './pressureInk';
import { smudgeRegion } from './smudgeRegion';
import { Stroke } from '../types/harmony';
import { getBinaryCircleStamp, getProceduralTip, hash2d, renderVariableWidthRibbon, resampleByDistance, smoothPoints, subdivideCurve } from './brushGeometry';
import { sketchPaperImg, getSketchScratch, getTintedSutTip } from './brushSurfaces';
import { globalEcoMode } from './renderQuality';
import { createLiveDabState } from './dabSpacing';
import { renderIncrementalDabsWithState } from './liveBrush';
import { strokeCurve } from './strokeCurve';
import { paintOpacityPen } from './opacityPen';

export function paintBrush(ctx:CanvasRenderingContext2D,stroke:Stroke,activeColor:string,opacityMultiplier:number,exactPath:boolean,liveInk:boolean) {
const pts=stroke.points;
if(!pts.length)return;

    const minRatio = stroke.minSizeRatio ?? 0.05;
    const preset = stroke.preset || 'sai_pen';
    const ecoMult = globalEcoMode ? 1.55 : 1;
    const tipColor = stroke.tool === 'eraser' ? '#000000' : activeColor;
    const baseOp = stroke.opacity * opacityMultiplier;

    const stamp=stroke.pressureMapping?.stamp;
    if(stamp?.frames.length){
      visitStamp(stroke,stamp,(img,pt,x,y,w,h,angle,weight)=>{
        if(!img.complete||!img.naturalWidth)return;
        ctx.globalAlpha=baseOp*weight*inkPressure(stroke,pt.pressure??1,1,pt);
        if(!angle&&!stroke.mirroredStampWidth){
          ctx.drawImage(img,x-w/2,y-h/2,w,h);
          return;
        }
        ctx.save();
        ctx.translate(x,y);
        ctx.rotate(angle);
        if(stroke.mirroredStampWidth)ctx.scale(-1,1);
        ctx.drawImage(img,-w/2,-h/2,w,h);
        ctx.restore();
      });
      return;
    }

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

    const smoothing = stroke.smoothing ?? 35;
    const curvePts = exactPath ? pts : liveInk
      ? subdivideCurve(smoothPoints(pts, smoothing))
      : strokeCurve(pts, smoothing);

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
      ribbonInk(ctx,curvePts,stroke.size,tipColor,stroke.pressureMapping,liveInk);
      renderVariableWidthRibbon(ctx,curvePts,calcRadius, undefined, stroke.smoothEdges);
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
        renderVariableWidthRibbon(ctx, curvePts, calcRadius, undefined, stroke.smoothEdges);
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
    } else if ((preset === 'blur_soft' || isSmudge(preset)) && stroke.tool !== 'eraser') {
      smudgeRegion(ctx, curvePts, stroke, baseOp, ecoMult);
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
      paintOpacityPen(ctx, stroke, curvePts, ecoMult, opacityMultiplier, minRatio, tipColor);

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
          renderVariableWidthRibbon(sctx, curvePts, calcRadius, undefined, stroke.smoothEdges);
          sctx.restore();
          ctx.globalAlpha = baseOp;
          ctx.drawImage(scratch.canvas, 0, 0, bw, bh, bx, by, bw, bh);
          return;
        }
      }
      renderVariableWidthRibbon(ctx, curvePts, calcRadius, undefined, stroke.smoothEdges);
    }
}
