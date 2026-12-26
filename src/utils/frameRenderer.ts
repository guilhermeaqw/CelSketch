import { adjustmentsAtFrame, postAtFrame } from './frameGlitch.ts';
import { outlined } from './layerOutline';
import { rasterPreviewLayer } from './rasterPreviewLayer';
import { applyAdjustment, applyScaledPost, beginAdjustmentStack, compositionOrder } from './adjustmentStack';
import { applyTonalCurve } from './tonalCurve';
import { type DrawingLayer, type PostProcessSettings, type Stroke } from '../types/harmony';
import { getEffectiveFrameStrokes, getInterpolatedLayerTransform, getLayerEffectiveOpacity, isLayerEffectivelyVisible } from './layerResolver';
import { applyCameraTransformToCtx, getActiveCameraLayer, getInterpolatedCamera } from './cameraUtils';
import { orderedPaper, onWhite } from './orderedPaper';
import { renderStroke } from './strokePainter';
import { lineSutImg, sketchSutImg, sketchPaperImg } from './brushSurfaces';
import { globalEcoMode } from './renderQuality';
import { celCacheable, type ExportFrameCache } from './exportFrameCache.ts';
import { ensureRfScratch, scratchCanvases, withLayerMasks } from './frameScratch.ts';
export { withLayerMasks } from './frameScratch.ts';

// Only the most recent rasterization can own the shared scratch surface.
// No additional full-resolution bitmap is retained.
export interface CaptureRaster {
  source?: (layer: DrawingLayer, strokes: Stroke[], frame: number, width: number, height: number) => HTMLCanvasElement | undefined;
  strokes?: readonly Stroke[];
  eco?: boolean;
}
let scratchOwner: CaptureRaster | undefined;

export function renderFrameToCanvas(...args: Parameters<typeof frameSlices>) {
  const job = frameSlices(...args);
  while (!job.next().done) { /* synchronous export */ }
}

// Isolate partially painted layers. Shared mask and clipping buffers remain atomic.
export function* frameSlices(
  canvas: HTMLCanvasElement,
  layers: DrawingLayer[],
  frame: number,
  width: number,
  height: number,
  bgColor: string | null = '#ffffff',
  useCamera = true,
  postProcess?: PostProcessSettings | null,
  captureRaster?: CaptureRaster,
  preview?: {
    scale:number;
    native?:boolean;
    share?:(ctx:CanvasRenderingContext2D, stack:DrawingLayer[], start:number, paper:string|null)=>number;
    painter:(layer:DrawingLayer)=>(ctx:CanvasRenderingContext2D,stroke:Stroke)=>void;
  },
  sliceFrame = false,
  exportCache?: ExportFrameCache
) {
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  ctx.clearRect(0, 0, width, height);
  const paper = bgColor && bgColor !== 'transparent' ? orderedPaper(layers) : undefined;
  if (paper && bgColor?.startsWith('rgba(255,255,255,')) bgColor = null;
  if (bgColor) {
    ctx.fillStyle = bgColor;
    ctx.fillRect(0, 0, width, height);
  }

  // Full-resolution previews must never resize or claim the recording scratch.
  const privateLayer = sliceFrame || preview ? isolatedOutput(width, height) : undefined;
  // Borrow only during a synchronous draw. A yield can replace the stage bitmap.
  const borrow = !preview && captureRaster?.source;
  if (privateLayer) captureRaster = undefined;

  const camLayer = useCamera ? getActiveCameraLayer(layers) : null;
  let cameraSaved = false;
  let privateGroup: CanvasRenderingContext2D | undefined;
  let privateOutput: CanvasRenderingContext2D | undefined;
  try {
    if (camLayer) {
      const cam = getInterpolatedCamera(camLayer, frame);
      ctx.save();
      cameraSaved = true;
      applyCameraTransformToCtx(ctx, cam, width, height);
    }

    const drawingStack = adjustmentsAtFrame(compositionOrder([...layers].reverse().filter(l=>l.type!=='camera')).filter(l=>preview||l.type==='drawing'), frame);
    const scale = preview?.scale ?? 1;
    if (!preview && !privateLayer && (scratchCanvases.layer?.width !== width || scratchCanvases.layer.height !== height)) {
      scratchOwner = undefined;
    }
    const layerScratch = privateLayer
      ? { canvas: privateLayer.canvas, ctx: privateLayer }
      : ensureRfScratch('layer', width, height);
    if (!layerScratch) return;
    const { canvas: layerCanvas, ctx: lctx } = layerScratch;

    let prepared: DrawingLayer | undefined;
    const drawRawLayer = (
      targetCtx: CanvasRenderingContext2D,
      layer: DrawingLayer,
      compositeOp: GlobalCompositeOperation
    ) => {
      const strokes = getEffectiveFrameStrokes(layer, frame);
      if (strokes.length === 0 && layer !== paper) return false;
      // Export session: reuse the cel raster by identity. The cached canvas
      // is only read below (tonal/paper copy it), never painted into, and the
      // shared layer scratch is untouched, so timelapse ownership survives.
      let sourceCanvas = layerCanvas;
      const surfacesReady = lineSutImg.complete && sketchSutImg.complete && sketchPaperImg.complete;
      const shared = borrow && prepared !== layer && borrow(layer, strokes, frame, width, height);
      const cached = shared || (exportCache && !preview && !privateLayer && !captureRaster &&
        strokes.length > 0 && surfacesReady && celCacheable(strokes)
        ? exportCache.raster(strokes, width, height) ?? null
        : undefined);
      if (cached) {
        sourceCanvas = cached;
      } else if (cached === null) {
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const cctx = canvas.getContext('2d');
        if (!cctx) return false;
        for (const stroke of strokes) renderStroke(cctx, stroke);
        exportCache!.store(strokes, canvas);
        sourceCanvas = canvas;
      } else {
        const previous = captureRaster && scratchOwner === captureRaster && captureRaster.eco === globalEcoMode
          ? captureRaster.strokes : undefined;
        if (!preview && !privateLayer) scratchOwner = undefined;
        const append = previous && strokes.length > previous.length &&
          previous.every((stroke, index) => strokes[index] === stroke);
        if (!append && prepared !== layer) lctx.clearRect(0, 0, width, height);
        const paint = prepared === layer ? null : preview?.painter(layer) ?? renderStroke;
        for (let i = append ? previous.length : 0; paint && i < strokes.length; i++) {
          paint(lctx, strokes[i]);
        }
        if (captureRaster && surfacesReady &&
            strokes.every(st => st.tool === 'brush' || st.tool === 'eraser' || st.tool === 'pencil')) {
          captureRaster.strokes = strokes;
          captureRaster.eco = globalEcoMode;
          scratchOwner = captureRaster;
        }
      }
      const kf = getInterpolatedLayerTransform(layer, frame);
      targetCtx.save();
      targetCtx.globalAlpha = getLayerEffectiveOpacity(layer, layers, frame, kf.opacity);
      targetCtx.globalCompositeOperation = compositeOp;
      if (layer.effects) {
        const filters: string[] = [];
        if (layer.effects.blur > 0) filters.push(`blur(${layer.effects.blur * scale}px)`);
        if (layer.effects.glow > 0) {
          filters.push(`drop-shadow(0 0 ${layer.effects.glow * scale}px ${layer.effects.glowColor})`);
        }
        if (layer.effects.dropShadow) {
          filters.push(`drop-shadow(${6*scale}px ${6*scale}px ${8*scale}px rgba(0,0,0,0.45))`);
        }
        if (filters.length > 0) targetCtx.filter = filters.join(' ');
      }
      targetCtx.translate(width / 2, height / 2);
      if (!preview || preview.native) {
        targetCtx.translate(kf.x,kf.y);
        targetCtx.rotate((kf.rotation * Math.PI) / 180);
        targetCtx.scale(kf.scale, kf.scale);
      }
      const toned=applyTonalCurve(layer === paper ? onWhite(sourceCanvas) : sourceCanvas,layer.effects?.curveMid,layer.effects?.curvePoints);
      targetCtx.drawImage(outlined(toned,layer.effects?.outline,preview && !preview.native ? scale*Math.abs(kf.scale) : 1), -width / 2, -height / 2);
      targetCtx.restore();
      return true;
    };

    const solo = layers.some(l => l.solo && l.type !== 'folder');
    const incremental = sliceFrame || !!preview;
    if (incremental && layers.some(l => l.adjustment && l.visible && !l.clippingMask)) {
      privateOutput = isolatedOutput(width, height);
    }
    const output = privateOutput ?? beginAdjustmentStack(ctx, layers, width, height);
    let deadline = incremental ? performance.now()+3 : Infinity;
    const drawTransformedLayer = withLayerMasks(layers, width, height, drawRawLayer);
    function* prepareLayer(layer:DrawingLayer) {
      prepared=undefined;
      if (!privateLayer) return;
      const strokes=getEffectiveFrameStrokes(layer,frame);
      if (strokes.length<=1 || (borrow && borrow(layer,strokes,frame,width,height))) return;
      if (performance.now()>=deadline) {
        yield;
        deadline=performance.now()+3;
      }
      const paint=preview?.painter(layer) ?? renderStroke;
      deadline=yield* rasterPreviewLayer(lctx,strokes,paint,deadline);
      prepared=layer;
    }
    for (let i = 0; i < drawingStack.length; i++) {
      if (incremental && performance.now() >= deadline) {
        yield;
        deadline = performance.now()+3;
      }
      const consumed = preview?.share?.(output,drawingStack,i,output===ctx ? bgColor : null);
      if(consumed){i+=consumed-1;continue;}
      const layer = drawingStack[i];
      if (layer.clippingMask) continue;

      let j = i + 1;
      while (j < drawingStack.length && drawingStack[j].clippingMask) j++;

      const baseVisible = isLayerEffectivelyVisible(layer, layers, solo);
      if (!baseVisible) {
        i = j - 1;
        continue;
      }

      const visibleChildren: DrawingLayer[] = [];
      for (let k = i + 1; k < j; k++) {
        if (isLayerEffectivelyVisible(drawingStack[k], layers, solo)) {
          visibleChildren.push(drawingStack[k]);
        }
      }

      if(layer.adjustment){
        applyAdjustment(output, layer, layers, frame, drawRawLayer, scale, bgColor === '#ffffff' || bgColor === '#fff' || bgColor === 'rgba(255,255,255,1)' ? bgColor : null);
        i=j-1;
        continue;
      }
      if (visibleChildren.length === 0) {
        yield* prepareLayer(layer);
        drawTransformedLayer(output, layer, layer.blendMode || 'source-over');
        prepared = undefined;
      } else {
        // A preview may suspend between any two clipped children. Never
        // retain the global scratch while the stage or an export can use it.
        if (privateLayer) privateGroup ??= isolatedOutput(width,height);
        const groupScratch = privateGroup ? {canvas:privateGroup.canvas,ctx:privateGroup}
          : ensureRfScratch('group', width, height);
        if (groupScratch) {
          const { canvas: groupCanvas, ctx: gctx } = groupScratch;
          gctx.clearRect(0, 0, width, height);
          yield* prepareLayer(layer);
          const drewBase = drawTransformedLayer(gctx, layer, 'source-over');
          if (drewBase) {
            for (const child of visibleChildren) {
              prepared=undefined;
              if (child.adjustment) {
                applyAdjustment(gctx, child, layers, frame, drawRawLayer, scale);
                continue;
              }
              yield* prepareLayer(child);
              const childBlend = child.blendMode || 'source-over';
              if (childBlend === 'source-over') {
                drawTransformedLayer(gctx, child, 'source-atop');
              } else {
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
            output.save();
            output.globalCompositeOperation = layer.blendMode || 'source-over';
            output.drawImage(groupCanvas, 0, 0);
            output.restore();
          }
        }
        prepared=undefined;
        i = j - 1;
      }
    }
    if (output !== ctx) ctx.drawImage(output.canvas, 0, 0);
  } finally {
    if (cameraSaved) ctx.restore();
    if (privateLayer) privateLayer.canvas.width = 0;
    if (privateOutput) privateOutput.canvas.width = 0;
    if (privateGroup) privateGroup.canvas.width = 0;
  }
  applyScaledPost(canvas, postAtFrame(postProcess, frame), preview?.scale);
}

function isolatedOutput(width: number, height: number) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Não foi possível criar a superfície da prévia.');
  return context;
}
