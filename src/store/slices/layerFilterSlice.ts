import { pushHistory } from '../historyBudget';
import { adjustHexHsl } from '../../utils/hsvUtils';
import { adjustHexLevels, isNoopLevels } from '../../utils/levelsUtils';
import { applyBlurToCanvas, isNoopBlur } from '../../utils/blurUtils';
import { renderStroke } from '../../utils/canvasRenderer';
import type { Stroke } from '../../types/harmony';
import type { HarmonySet, HarmonyState } from '../types';
import {
  cloneStrokesWithNewIds,
  makeSnapshot,
  resolveEffectiveStrokes,
  splitCelDurationsAt
} from '../storeHelpers';
import { canEditStrokes } from './strokeSlice';
import { filterTargetIds } from '../filterTargets';

export const createLayerFilterSlice = (set: HarmonySet) => ({
  applyLayerHsv: (hDelta, sDelta, vDelta, allFrames, colorize = false) =>
    set((s) => {
      if (!colorize && hDelta === 0 && sDelta === 0 && vDelta === 0) return { hsvPreview: null };
      const targetIds = filterTargetIds(s.layers, s.activeLayerId, s.selectedLayerIds);
      if (!targetIds.size) return { hsvPreview: null };
      const snapshot = makeSnapshot(s);
      const step = { h: hDelta, s: sDelta, v: vDelta, ...(colorize ? { colorize: true } : {}) };
      const colorCache = new Map<string, string>();
      const adjustStroke = (st: Stroke): Stroke => {
        if (st.tool === 'eraser' || st.tool === 'erase_poly') return st;
        if (st.tool === 'image') {
          const prevList = st.hsvFilters
            ? st.hsvFilters
            : st.hsvFilter
              ? [st.hsvFilter]
              : [];
          return {
            ...st,
            hsvFilter: undefined,
            hsvFilters: [...prevList, step]
          };
        }
        // Many strokes share a color; adjust each distinct hex once.
        const adjust = (hex: string) => {
          let next = colorCache.get(hex);
          if (next === undefined) {
            next = adjustHexHsl(hex, hDelta, sDelta, vDelta, colorize);
            colorCache.set(hex, next);
          }
          return next;
        };
        return {
          ...st,
          color: adjust(st.color),
          ...(st.secondaryColor ? { secondaryColor: adjust(st.secondaryColor) } : {})
        };
      };
      const layers = s.layers.map((l) => {
        if (!targetIds.has(l.id)) return l;
        const updatedFrames: Record<number, Stroke[]> = {};
        for (const [fKey, strokes] of Object.entries(l.frames)) {
          const fNum = Number(fKey);
          if (allFrames || fNum === s.currentFrame) {
            updatedFrames[fNum] = strokes.map(adjustStroke);
          } else {
            updatedFrames[fNum] = strokes;
          }
        }
        let nextDur = l.celDurations;
        // If adjusting only the current frame and it is displaying a held/stretched Cel, materialize it cleanly!
        if (!allFrames && l.frames[s.currentFrame] === undefined) {
          const effective = resolveEffectiveStrokes(l, s.currentFrame);
          if (effective.length > 0) {
            updatedFrames[s.currentFrame] = cloneStrokesWithNewIds(effective, 'st-hsv').map(adjustStroke);
            nextDur = splitCelDurationsAt(l.celDurations, s.currentFrame, true);
          }
        }
        return { ...l, frames: updatedFrames, celDurations: nextDur };
      });
      return {
        undoStack: pushHistory(s.undoStack, snapshot),
        redoStack: [],
        layers,
        hsvPreview: null,
        isDirty: true
      };
    }),
  setLevelsModalOpen: (levelsModalOpen, levelsMode = 'levels') => set({ levelsModalOpen, levelsMode, levelsPreview: null }),
  setLevelsPreview: (levelsPreview) => set({ levelsPreview }),
  applyLayerLevels: (adj, allFrames) =>
    set((s) => {
      if (isNoopLevels(adj)) return { levelsPreview: null };
      const targetIds = filterTargetIds(s.layers, s.activeLayerId, s.selectedLayerIds);
      if (!targetIds.size) return { levelsPreview: null };
      const snapshot = makeSnapshot(s);
      const step = { ...adj };
      const colorCache = new Map<string, string>();
      const adjustStroke = (st: Stroke): Stroke => {
        if (st.tool === 'eraser' || st.tool === 'erase_poly') return st;
        if (st.tool === 'image') {
          return {
            ...st,
            levelsFilters: [...(st.levelsFilters || []), step]
          };
        }
        const adjust = (hex: string) => {
          let next = colorCache.get(hex);
          if (next === undefined) {
            next = adjustHexLevels(hex, step);
            colorCache.set(hex, next);
          }
          return next;
        };
        return {
          ...st,
          color: adjust(st.color),
          ...(st.secondaryColor ? { secondaryColor: adjust(st.secondaryColor) } : {})
        };
      };
      const layers = s.layers.map((l) => {
        if (!targetIds.has(l.id)) return l;
        const updatedFrames: Record<number, Stroke[]> = {};
        for (const [fKey, strokes] of Object.entries(l.frames)) {
          const fNum = Number(fKey);
          if (allFrames || fNum === s.currentFrame) {
            updatedFrames[fNum] = strokes.map(adjustStroke);
          } else {
            updatedFrames[fNum] = strokes;
          }
        }
        let nextDur = l.celDurations;
        if (!allFrames && l.frames[s.currentFrame] === undefined) {
          const effective = resolveEffectiveStrokes(l, s.currentFrame);
          if (effective.length > 0) {
            updatedFrames[s.currentFrame] = cloneStrokesWithNewIds(effective, 'st-lvl').map(adjustStroke);
            nextDur = splitCelDurationsAt(l.celDurations, s.currentFrame, true);
          }
        }
        return { ...l, frames: updatedFrames, celDurations: nextDur };
      });
      return {
        undoStack: pushHistory(s.undoStack, snapshot),
        redoStack: [],
        layers,
        levelsPreview: null,
        isDirty: true
      };
    }),
  setBlurModalOpen: (blurModalOpen) => set({ blurModalOpen, blurPreview: null }),
  setBlurPreview: (blurPreview) => set({ blurPreview }),
  applyLayerBlur: (cfg, allFrames, prepared) =>
    set((s) => {
      if (isNoopBlur(cfg) || typeof document === 'undefined') return { blurPreview: null };
      const targetLayer = s.layers.find((l) => l.id === s.activeLayerId);
      if (!canEditStrokes(targetLayer)) {
        return { blurPreview: null };
      }
      const snapshot = makeSnapshot(s);
      const srcCanvas = document.createElement('canvas');
      const dstCanvas = document.createElement('canvas');

      const blurFrameStrokes = (strokes: Stroke[], fNum: number): Stroke[] => {
        if (!strokes || strokes.length === 0) return strokes;
        let url = prepared?.get(fNum);
        if (!url) {
          srcCanvas.width = s.canvasWidth;
          srcCanvas.height = s.canvasHeight;
          const sctx = srcCanvas.getContext('2d');
          if (!sctx) return strokes;
          for (const st of strokes) renderStroke(sctx, st);
          applyBlurToCanvas(srcCanvas, dstCanvas, cfg);
          url = dstCanvas.toDataURL('image/png');
        }
        return [
          {
            id: `st-blur-${Date.now()}-${fNum}-${Math.random().toString(36).slice(2, 5)}`,
            tool: 'image',
            artLayer: 'LA',
            swatchId: 'sw-black',
            color: '#ffffff',
            size: 1,
            opacity: 1,
            smoothing: 0,
            points: [{ x: 0, y: 0 }],
            imageDataUrl: url,
            imageX: 0,
            imageY: 0,
            imageW: s.canvasWidth,
            imageH: s.canvasHeight
          }
        ];
      };

      const layers = s.layers.map((l) => {
        if (l.id !== s.activeLayerId) return l;
        const updatedFrames: Record<number, Stroke[]> = {};
        for (const [fKey, strokes] of Object.entries(l.frames)) {
          const fNum = Number(fKey);
          if (allFrames || fNum === s.currentFrame) {
            updatedFrames[fNum] = blurFrameStrokes(strokes, fNum);
          } else {
            updatedFrames[fNum] = strokes;
          }
        }
        let nextDur = l.celDurations;
        if (!allFrames && l.frames[s.currentFrame] === undefined) {
          const effective = resolveEffectiveStrokes(l, s.currentFrame);
          if (effective.length > 0) {
            updatedFrames[s.currentFrame] = blurFrameStrokes(effective, s.currentFrame);
            nextDur = splitCelDurationsAt(l.celDurations, s.currentFrame, true);
          }
        }
        return { ...l, frames: updatedFrames, celDurations: nextDur };
      });

      return {
        undoStack: pushHistory(s.undoStack, snapshot),
        redoStack: [],
        layers,
        blurPreview: null,
        isDirty: true
      };
    }),
} satisfies Partial<HarmonyState>);
