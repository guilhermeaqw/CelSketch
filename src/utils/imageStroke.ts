import { paintPerspectiveImage } from './perspectiveImage';
import { type Stroke } from '../types/harmony';
import { getCachedImage, pendingCrop } from './layerResolver';
import { getFilteredImage } from './filteredImageCache';
import { getOnionTintCanvas } from './brushSurfaces';

export function paintImageStroke(ctx:CanvasRenderingContext2D, stroke:Stroke, tintColor:string|undefined){
if(!stroke.imageDataUrl)return;
const pts=stroke.points;
    const img = getCachedImage(stroke.imageDataUrl);
    const crop = pendingCrop(img);
    const width = crop?.width ?? img.naturalWidth;
    const height = crop?.height ?? img.naturalHeight;
    if (crop || (img.complete && width > 0)) {
      // Optional Onion-Skin tinting for image strokes (Paint Bucket fills, cutouts, etc.)
      let drawSource: CanvasImageSource = crop ?? img;
      if (tintColor) {
        const tw = width;
        const th = height;
        const tintBuf = getOnionTintCanvas(tw, th);
        if (tintBuf) {
          tintBuf.ctx.drawImage(drawSource, 0, 0);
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
          if (!crop) drawSource = getFilteredImage(img, hsvSteps, lvlSteps);
        }
      }
      if (stroke.imageQuad) {
        // Exact quad rendering (supports rotation, flip H/V, skew, and 4-corner perspective!)
        const { tl, tr, br, bl } = stroke.imageQuad;
        const sw = width;
        const sh = height;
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
          paintPerspectiveImage(ctx, drawSource, sw, sh, stroke.imageQuad);
        }
      } else {
        ctx.drawImage(
          drawSource,
          stroke.imageX ?? 0,
          stroke.imageY ?? 0,
          stroke.imageW ?? width,
          stroke.imageH ?? height
        );
      }
    }
}
