import type { useStrokeSession } from './useStrokeSession';
import type { useStageTransform } from './useStageTransform';
import type { useStageScene } from './useStageScene';
import type { useStageCrop } from './useStageCrop';
import type { createPaintDrag } from './createPaintDrag';
import { dragPerspective, sameQuad, validQuad } from '../canvas/perspectiveTransform';
import { cloneQuad } from '../canvas/transformHelpers';
import React from 'react';
import { type Point } from '../../types/harmony';
type Inputs = {
  gesture: Pick<ReturnType<typeof useStrokeSession>, 'draggingVpIndex' | 'setVanishingPoints'>;
  transformState: Pick<
    ReturnType<typeof useStageTransform>,
    | 'transformActive'
    | 'transformQuad'
    | 'activeTransformHandle'
    | 'transformDragStart'
    | 'setHoverTransformHandle'
    | 'hitTestTransformHandle'
    | 'transformSubMode'
    | 'setTransformQuad'
  >;
  scene: Pick<ReturnType<typeof useStageScene>, 'cropMode'>;
  crop: Pick<
    ReturnType<typeof useStageCrop>,
    'activeCropHandle' | 'cropDragStart' | 'setCropRect' | 'setHoverCropHandle' | 'hitTestCropHandle'
  >;
  dragPaint: ReturnType<typeof createPaintDrag>;
};

export function createToolDrag({ gesture, transformState, scene, crop, dragPaint }: Inputs) {
  const { draggingVpIndex, setVanishingPoints } = gesture;
  const {
    transformActive,
    transformQuad,
    activeTransformHandle,
    transformDragStart,
    setHoverTransformHandle,
    hitTestTransformHandle,
    transformSubMode,
    setTransformQuad
  } = transformState;
  const { cropMode } = scene;
  const { activeCropHandle, cropDragStart, setCropRect, setHoverCropHandle, hitTestCropHandle } = crop;
  return (e: React.PointerEvent<HTMLCanvasElement>, pt: Point) => {
    // Dragging a Perspective Vanishing Point
    if (draggingVpIndex !== null) {
      setVanishingPoints((prev) => prev.map((vp, idx) => (idx === draggingVpIndex ? { x: pt.x, y: pt.y } : vp)));
      return;
    }

    // Free Transform Mode (Ctrl+T) pointer move
    if (transformActive && transformQuad) {
      if (!activeTransformHandle || !transformDragStart) {
        setHoverTransformHandle(hitTestTransformHandle(pt, transformQuad));
        return;
      }
      const dx = pt.x - transformDragStart.pt.x;
      const dy = pt.y - transformDragStart.pt.y;
      const q = cloneQuad(transformDragStart.quad);

      if (activeTransformHandle === 'move') {
        // Hold Shift while moving -> lock strictly to horizontal or vertical axis!
        let mdx = dx;
        let mdy = dy;
        if (e.shiftKey) {
          if (Math.abs(mdx) >= Math.abs(mdy)) mdy = 0;
          else mdx = 0;
        }
        q.tl.x += mdx;
        q.tl.y += mdy;
        q.tr.x += mdx;
        q.tr.y += mdy;
        q.br.x += mdx;
        q.br.y += mdy;
        q.bl.x += mdx;
        q.bl.y += mdy;
      } else if (activeTransformHandle === 'rot') {
        const cx = (q.tl.x + q.tr.x + q.br.x + q.bl.x) / 4;
        const cy = (q.tl.y + q.tr.y + q.br.y + q.bl.y) / 4;
        const a0 = Math.atan2(transformDragStart.pt.y - cy, transformDragStart.pt.x - cx);
        const a1 = Math.atan2(pt.y - cy, pt.x - cx);
        let delta = a1 - a0;
        if (e.shiftKey) {
          // Snap rotation to 15-degree increments when holding Shift
          const snap = (15 * Math.PI) / 180;
          delta = Math.round(delta / snap) * snap;
        }
        const cos = Math.cos(delta);
        const sin = Math.sin(delta);
        const rotPt = (p: Point): Point => ({
          x: cx + (p.x - cx) * cos - (p.y - cy) * sin,
          y: cy + (p.x - cx) * sin + (p.y - cy) * cos
        });
        q.tl = rotPt(q.tl);
        q.tr = rotPt(q.tr);
        q.br = rotPt(q.br);
        q.bl = rotPt(q.bl);
      } else if (transformSubMode === 'perspective' || e.ctrlKey) {
        const next = dragPerspective(q, activeTransformHandle, dx, dy, e.shiftKey, e.altKey);
        if (!sameQuad(next, transformQuad)) setTransformQuad(next);
        return;
      } else if (
        activeTransformHandle === 'tl' ||
        activeTransformHandle === 'tr' ||
        activeTransformHandle === 'br' ||
        activeTransformHandle === 'bl'
      ) {
        // Local-basis Corner Scale (works cleanly at ANY rotation angle — zero division-by-zero explosion!)
        // Proportional by default; Shift = free stretch; Alt = scale from center
        const oppositeMap: Record<'tl' | 'tr' | 'br' | 'bl', 'br' | 'bl' | 'tl' | 'tr'> = {
          tl: 'br',
          tr: 'bl',
          br: 'tl',
          bl: 'tr'
        };
        const cx = (q.tl.x + q.tr.x + q.br.x + q.bl.x) / 4;
        const cy = (q.tl.y + q.tr.y + q.br.y + q.bl.y) / 4;
        const anchor = e.altKey ? { x: cx, y: cy } : q[oppositeMap[activeTransformHandle]];
        const origCorner = q[activeTransformHandle];

        // Compute quad local U and V unit axes
        const uVec = { x: q.tr.x - q.tl.x, y: q.tr.y - q.tl.y };
        const vVec = { x: q.bl.x - q.tl.x, y: q.bl.y - q.tl.y };
        const uLen = Math.hypot(uVec.x, uVec.y) || 1;
        const vLen = Math.hypot(vVec.x, vVec.y) || 1;
        const uHat = { x: uVec.x / uLen, y: uVec.y / uLen };
        const vHat = { x: vVec.x / vLen, y: vVec.y / vLen };

        const origRel = { x: origCorner.x - anchor.x, y: origCorner.y - anchor.y };
        const newRel = { x: origRel.x + dx, y: origRel.y + dy };

        // A perspective quad has oblique axes. Resolve along the dual basis
        // so switching back to scale does not shear the image on first movement.
        const det = uHat.x * vHat.y - uHat.y * vHat.x;
        if (Math.abs(det) < 1e-8) return;
        const localU = (x: number, y: number) => (x * vHat.y - y * vHat.x) / det;
        const localV = (x: number, y: number) => (y * uHat.x - x * uHat.y) / det;
        const origU = localU(origRel.x, origRel.y),
          origV = localV(origRel.x, origRel.y);
        const newU = localU(newRel.x, newRel.y),
          newV = localV(newRel.x, newRel.y);

        let su = Math.abs(origU) > 1 ? newU / origU : 1;
        let sv = Math.abs(origV) > 1 ? newV / origV : 1;
        if (!e.shiftKey) {
          // Project newRel onto origRel diagonal for silky proportional scaling at any angle!
          const diagLenSq = origRel.x * origRel.x + origRel.y * origRel.y;
          const uniform = diagLenSq > 1 ? (newRel.x * origRel.x + newRel.y * origRel.y) / diagLenSq : 1;
          su = uniform;
          sv = uniform;
        }
        // Clamp away from exact 0 so quad never collapses irreversibly
        if (Math.abs(su) < 0.03) su = su < 0 ? -0.03 : 0.03;
        if (Math.abs(sv) < 0.03) sv = sv < 0 ? -0.03 : 0.03;

        const scalePt = (p: Point): Point => {
          const rx = p.x - anchor.x;
          const ry = p.y - anchor.y;
          const pu = localU(rx, ry);
          const pv = localV(rx, ry);
          return {
            x: anchor.x + uHat.x * (pu * su) + vHat.x * (pv * sv),
            y: anchor.y + uHat.y * (pu * su) + vHat.y * (pv * sv)
          };
        };
        q.tl = scalePt(q.tl);
        q.tr = scalePt(q.tr);
        q.br = scalePt(q.br);
        q.bl = scalePt(q.bl);
      } else {
        // Local-basis Edge Stretch (works cleanly even when box is rotated! Alt = symmetric stretch)
        const uVec = { x: q.tr.x - q.tl.x, y: q.tr.y - q.tl.y };
        const vVec = { x: q.bl.x - q.tl.x, y: q.bl.y - q.tl.y };
        const uLen = Math.hypot(uVec.x, uVec.y) || 1;
        const vLen = Math.hypot(vVec.x, vVec.y) || 1;
        const uHat = { x: uVec.x / uLen, y: uVec.y / uLen };
        const vHat = { x: vVec.x / vLen, y: vVec.y / vLen };
        const projU = dx * uHat.x + dy * uHat.y;
        const projV = dx * vHat.x + dy * vHat.y;
        const du = { x: uHat.x * projU, y: uHat.y * projU };
        const dv = { x: vHat.x * projV, y: vHat.y * projV };

        if (activeTransformHandle === 't') {
          q.tl.x += dv.x;
          q.tl.y += dv.y;
          q.tr.x += dv.x;
          q.tr.y += dv.y;
          if (e.altKey) {
            q.bl.x -= dv.x;
            q.bl.y -= dv.y;
            q.br.x -= dv.x;
            q.br.y -= dv.y;
          }
        } else if (activeTransformHandle === 'b') {
          q.bl.x += dv.x;
          q.bl.y += dv.y;
          q.br.x += dv.x;
          q.br.y += dv.y;
          if (e.altKey) {
            q.tl.x -= dv.x;
            q.tl.y -= dv.y;
            q.tr.x -= dv.x;
            q.tr.y -= dv.y;
          }
        } else if (activeTransformHandle === 'l') {
          q.tl.x += du.x;
          q.tl.y += du.y;
          q.bl.x += du.x;
          q.bl.y += du.y;
          if (e.altKey) {
            q.tr.x -= du.x;
            q.tr.y -= du.y;
            q.br.x -= du.x;
            q.br.y -= du.y;
          }
        } else if (activeTransformHandle === 'r') {
          q.tr.x += du.x;
          q.tr.y += du.y;
          q.br.x += du.x;
          q.br.y += du.y;
          if (e.altKey) {
            q.tl.x -= du.x;
            q.tl.y -= du.y;
            q.bl.x -= du.x;
            q.bl.y -= du.y;
          }
        }
      }
      if (validQuad(q) && !sameQuad(q, transformQuad)) setTransformQuad(q);
      return;
    }

    // Canvas Crop Mode pointer move
    if (cropMode) {
      if (activeCropHandle && cropDragStart) {
        const dx = pt.x - cropDragStart.pt.x;
        const dy = pt.y - cropDragStart.pt.y;
        const r = { ...cropDragStart.rect };
        const minSize = 64;

        if (activeCropHandle === 'move') {
          r.left += dx;
          r.right += dx;
          r.top += dy;
          r.bottom += dy;
        } else {
          if (activeCropHandle.includes('w')) r.left = Math.min(r.right - minSize, r.left + dx);
          if (activeCropHandle.includes('e')) r.right = Math.max(r.left + minSize, r.right + dx);
          if (activeCropHandle.includes('n')) r.top = Math.min(r.bottom - minSize, r.top + dy);
          if (activeCropHandle.includes('s')) r.bottom = Math.max(r.top + minSize, r.bottom + dy);
        }
        setCropRect(r);
      } else {
        setHoverCropHandle(hitTestCropHandle(pt));
      }
      return;
    }

    return dragPaint(e, pt);
  };
}
