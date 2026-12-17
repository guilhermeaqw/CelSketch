import { rasterPreviewLayer } from './rasterPreviewLayer';
import { applyAdjustment, beginAdjustmentStack, compositionOrder } from './adjustmentStack';
import { applyTonalCurve } from './tonalCurve';
import { DrawingLayer, PostProcessSettings, Stroke } from '../types/harmony';
import { getEffectiveFrameStrokes, getInterpolatedLayerTransform, getLayerEffectiveOpacity, isLayerEffectivelyVisible } from './layerResolver';
import { applyPostProcessToCanvas, hasActivePostProcess } from './postProcessUtils';
import { applyCameraTransformToCtx, getActiveCameraLayer, getInterpolatedCamera } from './cameraUtils';
import { renderStroke } from './strokePainter';
import { lineSutImg, sketchSutImg, sketchPaperImg } from './brushSurfaces';
import { globalEcoMode } from './renderQuality';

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
      ? layers.find(l => l.id === id && l.type === 'drawing' && !l.adjustment)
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
    share?:(ctx:CanvasRenderingContext2D, stack:DrawingLayer[], start:number, paper:string|null)=>number;
    painter:(layer:DrawingLayer)=>(ctx:CanvasRenderingContext2D,stroke:Stroke)=>void;
  },
  sliceFrame = false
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

  // Full-resolution previews must never resize or claim the recording scratch.
  const privateLayer = sliceFrame || preview ? isolatedOutput(width, height) : undefined;
  if (privateLayer) captureRaster = undefined;

  // Apply 2D Camera layer transform if present, visible, and enabled!
  const camLayer = useCamera ? getActiveCameraLayer(layers) : null;
  let cameraSaved = false;
  let privateOutput: CanvasRenderingContext2D | undefined;
  try {
    if (camLayer) {
      const cam = getInterpolatedCamera(camLayer, frame);
      ctx.save();
      cameraSaved = true;
      applyCameraTransformToCtx(ctx, cam, width, height);
    }

    // Group clipping masks with their base layer BEFORE visibility filtering so hiding a base hides its clipped children cleanly!
    const drawingStack = compositionOrder([...layers].reverse().filter((l) => l.type === 'drawing'));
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
      if (strokes.length === 0) return false;
      const previous = captureRaster && scratchOwner === captureRaster && captureRaster.eco === globalEcoMode
        ? captureRaster.strokes : undefined;
      if (!preview && !privateLayer) scratchOwner = undefined;
      // Only extend an immutable prefix. Undo, replacements, loaded images,
      // font changes and other consumers of the scratch surface force a repaint.
      const append = previous && strokes.length > previous.length &&
        previous.every((stroke, index) => strokes[index] === stroke);
      if (!append && prepared !== layer) lctx.clearRect(0, 0, width, height);
      const paint = prepared === layer ? null : preview?.painter(layer) ?? renderStroke;
      for (let i = append ? previous.length : 0; paint && i < strokes.length; i++) {
        paint(lctx, strokes[i]);
      }
      if (captureRaster && lineSutImg.complete && sketchSutImg.complete && sketchPaperImg.complete &&
          strokes.every(st => st.tool === 'brush' || st.tool === 'eraser' || st.tool === 'pencil')) {
        captureRaster.strokes = strokes;
        captureRaster.eco = globalEcoMode;
        scratchOwner = captureRaster;
      }
      const kf = getInterpolatedLayerTransform(layer, frame);
      targetCtx.save();
      targetCtx.globalAlpha = getLayerEffectiveOpacity(layer, layers, frame, kf.opacity);
      targetCtx.globalCompositeOperation = compositeOp;
      if (layer.effects) {
        const filters: string[] = [];
        if (layer.effects.blur > 0) filters.push(`blur(${layer.effects.blur * (preview?.scale ?? 1)}px)`);
        if (layer.effects.glow > 0) {
          filters.push(`drop-shadow(0 0 ${layer.effects.glow}px ${layer.effects.glowColor})`);
        }
        if (layer.effects.dropShadow) {
          filters.push('drop-shadow(6px 6px 8px rgba(0,0,0,0.45))');
        }
        if (filters.length > 0) targetCtx.filter = filters.join(' ');
      }
      // Preview painters already apply the layer transform in thumbnail space.
      targetCtx.translate(width / 2, height / 2);
      if (!preview) {
        targetCtx.translate(kf.x,kf.y);
        targetCtx.rotate((kf.rotation * Math.PI) / 180);
        targetCtx.scale(kf.scale, kf.scale);
      }
      targetCtx.drawImage(applyTonalCurve(layerCanvas,layer.effects?.curveMid,layer.effects?.curvePoints), -width / 2, -height / 2);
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
    for (let i = 0; i < drawingStack.length; i++) {
      if (incremental && performance.now() >= deadline) {
        yield;
        deadline = performance.now()+3;
      }
      const consumed = preview?.share?.(output,drawingStack,i,output===ctx ? bgColor : null);
      if(consumed){i+=consumed-1;continue;}
      const layer = drawingStack[i];
      // Orphan clippingMask at very bottom has no base -> skip
      if (layer.clippingMask) continue;

      // Collect consecutive clippingMask children directly above this base layer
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
        applyAdjustment(output,layer,layers,frame,drawRawLayer);
        i=j-1;
        continue;
      }
      if (visibleChildren.length === 0) {
        // One dense cel can monopolize input even in a one-layer document.
        // Finish its raster privately before applying opacity, masks or effects.
        if (privateLayer) {
          const strokes = getEffectiveFrameStrokes(layer, frame);
          if (strokes.length > 1) {
            const paint = preview?.painter(layer) ?? renderStroke;
            deadline = yield* rasterPreviewLayer(lctx, strokes, paint, deadline);
            prepared = layer;
          }
        }
        drawTransformedLayer(output, layer, layer.blendMode || 'source-over');
        prepared = undefined;
      } else {
        const groupScratch = ensureRfScratch('group', width, height);
        if (groupScratch) {
          const { canvas: groupCanvas, ctx: gctx } = groupScratch;
          gctx.clearRect(0, 0, width, height);
          const drewBase = drawTransformedLayer(gctx, layer, 'source-over');
          if (drewBase) {
            for (const child of visibleChildren) {
              if(child.adjustment){applyAdjustment(gctx,child,layers,frame,drawRawLayer);continue}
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
            output.save();
            output.globalCompositeOperation = layer.blendMode || 'source-over';
            output.drawImage(groupCanvas, 0, 0);
            output.restore();
          }
        }
        i = j - 1;
      }
    }
    if (output !== ctx) ctx.drawImage(output.canvas, 0, 0);
  } finally {
    if (cameraSaved) ctx.restore();
    if (privateLayer) privateLayer.canvas.width = 0;
    if (privateOutput) privateOutput.canvas.width = 0;
  }
  if (postProcess && hasActivePostProcess(postProcess)) {
    applyPostProcessToCanvas(canvas, postProcess);
  }
}

function isolatedOutput(width: number, height: number) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Não foi possível criar a superfície da prévia.');
  return context;
}
