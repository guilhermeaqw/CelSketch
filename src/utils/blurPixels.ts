import type { BlurSettings } from './blurUtils';
type Context = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

export function blurPixels(sctx: Context, dctx: Context, w: number, h: number, cfg: BlurSettings) {
  const srcImg = sctx.getImageData(0, 0, w, h);
  const sData = srcImg.data;
  const outImg = dctx.createImageData(w, h);
  const oData = outImg.data;

  // Find tight non-transparent bounding box to skip empty 85%+ of animation frames!
  let minX = w;
  let minY = h;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      if (sData[(row + x) * 4 + 3] > 0) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < minX || maxY < minY) {
    return;
  }

  if (cfg.mode === 'motion') {
    const dist = Math.max(1, Math.min(100, cfg.radius));
    const rad = ((cfg.angle || 0) * Math.PI) / 180;
    const dx = Math.cos(rad);
    const dy = Math.sin(rad);
    const taps = Math.max(9, Math.min(35, Math.round(dist * 0.9) | 1));

    // Precompute tap offsets and smooth weights
    const offsetsX = new Float32Array(taps);
    const offsetsY = new Float32Array(taps);
    const weights = new Float32Array(taps);
    let weightSum = 0;

    for (let i = 0; i < taps; i++) {
      const u = taps === 1 ? 0 : i / (taps - 1); // 0 .. 1
      let signedT: number;
      let wt: number;
      if (cfg.direction === 'forward') {
        signedT = u * dist;
        wt = 1 - u * 0.65; // strongest at origin, trails off forward
      } else if (cfg.direction === 'backward') {
        signedT = -u * dist;
        wt = 1 - u * 0.65;
      } else {
        signedT = (u - 0.5) * 2 * dist;
        const centerDist = Math.abs(u - 0.5) * 2;
        wt = 1 - centerDist * 0.55;
      }
      offsetsX[i] = -dx * signedT;
      offsetsY[i] = -dy * signedT;
      weights[i] = wt;
      weightSum += wt;
    }

    const padX = Math.ceil(Math.abs(dx) * dist) + 2;
    const padY = Math.ceil(Math.abs(dy) * dist) + 2;
    const x0 = Math.max(0, minX - padX);
    const y0 = Math.max(0, minY - padY);
    const x1 = Math.min(w - 1, maxX + padX);
    const y1 = Math.min(h - 1, maxY + padY);
    const invWeightSum = 1 / weightSum;

    for (let y = y0; y <= y1; y++) {
      const row = y * w;
      for (let x = x0; x <= x1; x++) {
        let pr = 0;
        let pg = 0;
        let pb = 0;
        let pa = 0;
        for (let k = 0; k < taps; k++) {
          const sx = Math.round(x + offsetsX[k]);
          const sy = Math.round(y + offsetsY[k]);
          if (sx < 0 || sy < 0 || sx >= w || sy >= h) continue;
          const si = (sy * w + sx) * 4;
          const a = sData[si + 3];
          if (a === 0) continue;
          const wt = weights[k];
          const aw = a * wt;
          pr += sData[si] * aw;
          pg += sData[si + 1] * aw;
          pb += sData[si + 2] * aw;
          pa += aw;
        }
        if (pa > 0.5) {
          const oi = (row + x) * 4;
          const outA = Math.min(255, Math.round(pa * invWeightSum));
          if (outA > 0) {
            oData[oi] = Math.min(255, Math.round(pr / pa));
            oData[oi + 1] = Math.min(255, Math.round(pg / pa));
            oData[oi + 2] = Math.min(255, Math.round(pb / pa));
            oData[oi + 3] = outA;
          }
        }
      }
    }

    dctx.putImageData(outImg, 0, 0);
    return;
  }

  // Radial Blur (Zoom or Spin around centerX, centerY)
  const strength = Math.max(1, Math.min(80, cfg.radius));
  const cx = (cfg.centerX ?? 0.5) * w;
  const cy = (cfg.centerY ?? 0.5) * h;
  const taps = Math.max(9, Math.min(25, Math.round(strength * 0.5) | 1));
  const maxFrac = (strength / 100) * 0.24; // up to ~19% zoom streak
  const maxRad = (strength / 100) * 0.42;  // up to ~24 deg spin arc

  const pad = Math.ceil(strength * 2.4) + 8;
  const x0 = Math.max(0, minX - pad);
  const y0 = Math.max(0, minY - pad);
  const x1 = Math.min(w - 1, maxX + pad);
  const y1 = Math.min(h - 1, maxY + pad);
  const invTaps = 1 / taps;

  if (cfg.radialStyle === 'spin') {
    const cosArr = new Float32Array(taps);
    const sinArr = new Float32Array(taps);
    for (let k = 0; k < taps; k++) {
      const u = taps === 1 ? 0 : k / (taps - 1) - 0.5;
      const a = u * maxRad;
      cosArr[k] = Math.cos(a);
      sinArr[k] = Math.sin(a);
    }
    for (let y = y0; y <= y1; y++) {
      const row = y * w;
      const ry = y - cy;
      for (let x = x0; x <= x1; x++) {
        const rx = x - cx;
        let pr = 0, pg = 0, pb = 0, pa = 0;
        for (let k = 0; k < taps; k++) {
          const sx = Math.round(cx + rx * cosArr[k] - ry * sinArr[k]);
          const sy = Math.round(cy + rx * sinArr[k] + ry * cosArr[k]);
          if (sx < 0 || sy < 0 || sx >= w || sy >= h) continue;
          const si = (sy * w + sx) * 4;
          const a = sData[si + 3];
          if (a === 0) continue;
          pr += sData[si] * a;
          pg += sData[si + 1] * a;
          pb += sData[si + 2] * a;
          pa += a;
        }
        if (pa > 0.5) {
          const oi = (row + x) * 4;
          const outA = Math.min(255, Math.round(pa * invTaps));
          if (outA > 0) {
            oData[oi] = Math.min(255, Math.round(pr / pa));
            oData[oi + 1] = Math.min(255, Math.round(pg / pa));
            oData[oi + 2] = Math.min(255, Math.round(pb / pa));
            oData[oi + 3] = outA;
          }
        }
      }
    }
  } else {
    // Radial Zoom blur
    const scaleArr = new Float32Array(taps);
    for (let k = 0; k < taps; k++) {
      const u = taps === 1 ? 0 : k / (taps - 1);
      scaleArr[k] = 1 - u * maxFrac;
    }
    for (let y = y0; y <= y1; y++) {
      const row = y * w;
      const ry = y - cy;
      for (let x = x0; x <= x1; x++) {
        const rx = x - cx;
        let pr = 0, pg = 0, pb = 0, pa = 0;
        for (let k = 0; k < taps; k++) {
          const sc = scaleArr[k];
          const sx = Math.round(cx + rx * sc);
          const sy = Math.round(cy + ry * sc);
          if (sx < 0 || sy < 0 || sx >= w || sy >= h) continue;
          const si = (sy * w + sx) * 4;
          const a = sData[si + 3];
          if (a === 0) continue;
          pr += sData[si] * a;
          pg += sData[si + 1] * a;
          pb += sData[si + 2] * a;
          pa += a;
        }
        if (pa > 0.5) {
          const oi = (row + x) * 4;
          const outA = Math.min(255, Math.round(pa * invTaps));
          if (outA > 0) {
            oData[oi] = Math.min(255, Math.round(pr / pa));
            oData[oi + 1] = Math.min(255, Math.round(pg / pa));
            oData[oi + 2] = Math.min(255, Math.round(pb / pa));
            oData[oi + 3] = outA;
          }
        }
      }
    }
  }

  dctx.putImageData(outImg, 0, 0);
  return;
}
