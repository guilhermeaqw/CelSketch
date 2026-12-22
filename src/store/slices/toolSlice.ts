import { pushHistory } from '../historyBudget';
import { makeSnapshot } from '../storeHelpers';
import { isBlurBrush } from '../../utils/brushCatalog';
import type { BrushPresetId, ToolId } from '../../types/harmony';
import type { HarmonyGet, HarmonySet, HarmonyState } from '../types';

import { clampTip } from '../../utils/brushSize';
type BrushSettings=Pick<HarmonyState,'activeBrushPreset'|'brushSize'|'brushMinSize'|'brushOpacity'>;
const lastBrush:Partial<Record<'paint'|'smudge',BrushSettings>>={};
export function switchBrushMode(store: { getState: HarmonyGet; setState: HarmonySet }, smudge: boolean){
  const s=store.getState();
  const {activeBrushPreset,brushSize,brushMinSize,brushOpacity}=s;
  const current=isBlurBrush(activeBrushPreset);
  if(current!==smudge){
    lastBrush[current?'smudge':'paint']={activeBrushPreset,brushSize,brushMinSize,brushOpacity};
    const previous=lastBrush[smudge?'smudge':'paint'];
    if(previous)store.setState(previous);
    else s.selectBrushPreset(smudge?'blur_drag':'sai_pen');
  }
  s.setTool('brush');
  if(s.rightTab==='brushes')s.setRightTab('properties');
  // B mostra a pasta Padrão na galeria; Q mostra os pincéis de borrar.
  if(typeof window!=='undefined')
    window.dispatchEvent(new CustomEvent('celsketch:brush-gallery',{detail:smudge?'borrar':'padrao'}));
}

export const createToolSlice = (set: HarmonySet, get: HarmonyGet) => ({
  setTool: (activeTool) =>
    set((s) => {
      const selGroup: ToolId[] = ['lasso', 'polylasso', 'lassofill', 'polylassofill', 'rectselect', 'ellipseselect'];
      const shapeGroup: ToolId[] = ['line', 'curve', 'rectangle', 'ellipse', 'polygon', 'star', 'arrow'];
      const fillGroup: ToolId[] = ['paint', 'enclosefill', 'gradient'];
      return {
        activeTool,
        lastSelectionTool: selGroup.includes(activeTool) ? activeTool : s.lastSelectionTool,
        lastShapeTool: shapeGroup.includes(activeTool) ? activeTool : s.lastShapeTool,
        lastFillTool: fillGroup.includes(activeTool) ? activeTool : s.lastFillTool
      };
    }),
  activateSelectionGroup: (cycle = false) =>
    set((s) => {
      const selGroup: ToolId[] = ['lasso', 'polylasso', 'lassofill', 'polylassofill', 'rectselect', 'ellipseselect'];
      if (!cycle) {
        return { activeTool: s.lastSelectionTool };
      }
      const idx = selGroup.indexOf(s.lastSelectionTool);
      const next = selGroup[(idx + 1) % selGroup.length];
      return { activeTool: next, lastSelectionTool: next };
    }),
  activateShapeGroup: (cycle = false) =>
    set((s) => {
      const shapeGroup: ToolId[] = ['line', 'curve', 'rectangle', 'ellipse', 'polygon', 'star', 'arrow'];
      if (!cycle) {
        return { activeTool: s.lastShapeTool };
      }
      const idx = shapeGroup.indexOf(s.lastShapeTool);
      const next = shapeGroup[(idx + 1) % shapeGroup.length];
      return { activeTool: next, lastShapeTool: next };
    }),
  selectBrushPreset: (preset) => {
    const configs: Record<BrushPresetId, { size: number; minSize: number; opacity: number }> = {
      csp_line: { size: 17, minSize: 5, opacity: 1 },
      csp_sketch: { size: 14, minSize: 15, opacity: 0.78 },
      sai_pen: { size: 14, minSize: 5, opacity: 1 },
      sketch_graphite: { size: 12, minSize: 15, opacity: 0.65 },
      sai_pencil: { size: 10, minSize: 18, opacity: 0.78 },
      air_soft: { size: 52, minSize: 25, opacity: 0.35 },
      sai_airbrush: { size: 52, minSize: 25, opacity: 0.35 },
      sai_brush: { size: 30, minSize: 15, opacity: 0.85 },
      sai_water: { size: 36, minSize: 20, opacity: 0.48 },
      sai_marker: { size: 28, minSize: 65, opacity: 0.58 },
      fio_ink: { size: 16, minSize: 2.5, opacity: 1 },
      node_kuro: { size: 18, minSize: 1.5, opacity: 1 },
      node_mina: { size: 10, minSize: 13, opacity: .84 },
      node_trama: { size: 44, minSize: 16, opacity: 1 },
      node_sumi: { size: 38, minSize: 2, opacity: 1 },
      sai_inkpen: { size: 22, minSize: 3, opacity: 1 },
      sai_binary: { size: 6, minSize: 100, opacity: 1 },
      sai_opacity_pen: { size: 18, minSize: 8, opacity: 0.82 },
      blur_soft: { size: 42, minSize: 30, opacity: 0.22 },
      blur_drag: { size: 42, minSize: 30, opacity: 0.3 },
      blur_smudge: { size: 32, minSize: 20, opacity: 0.35 }
    };
    const {activeBrushPreset,brushSize,brushMinSize,brushOpacity}=get();
    if(isBlurBrush(activeBrushPreset)!==isBlurBrush(preset)){
      lastBrush[isBlurBrush(activeBrushPreset)?'smudge':'paint']={activeBrushPreset,brushSize,brushMinSize,brushOpacity};
    }
    const cfg = configs[preset]??configs.blur_smudge;
    set({
      activeBrushPreset: preset,
      activeTool: 'brush',
      brushSize: cfg.size,
      brushMinSize: cfg.minSize,
      brushOpacity: cfg.opacity
    });
  },
  setActiveColor: (activeColor) => set({ activeColor }),
  setSecondaryColor: (secondaryColor) => set({ secondaryColor }),
  swapColors: () =>
    set((s) => ({
      activeColor: s.secondaryColor,
      secondaryColor: s.activeColor
    })),
  pushRecentColor: (hex) =>
    set((s) => {
      if (s.recentColors[0] === hex) return s;
      const norm = hex.toLowerCase();
      const filtered = s.recentColors.filter((c) => c.toLowerCase() !== norm);
      return { recentColors: [hex, ...filtered].slice(0, 18) };
    }),
  setArtLayer: (activeArtLayer) => set({ activeArtLayer }),
  setBrushSize: (brushSize) => set({ brushSize: clampTip(get().brushSize, brushSize) }),
  setBrushMinSize: (brushMinSize) => set({ brushMinSize: Math.max(0, Math.min(100, brushMinSize)) }),
  setUsePressure: (usePressure) => set({ usePressure }),
  setBucketOpacity: (value) => set({ bucketOpacity: Math.max(0.05, Math.min(1, value)) }),
  setBrushOpacity: (brushOpacity) => set({ brushOpacity: Math.max(0.05, Math.min(1, brushOpacity)) }),
  setBrushSmoothing: (brushSmoothing) => set({ brushSmoothing: Math.max(0, Math.min(100, brushSmoothing)) }),
  setEraserSize: (eraserSize) => set({ eraserSize: clampTip(get().eraserSize, eraserSize) }),
  setEraserMinSize: (eraserMinSize) => set({ eraserMinSize: Math.max(0, Math.min(100, eraserMinSize)) }),
  setEraserOpacity: (eraserOpacity) => set({ eraserOpacity: Math.max(0.05, Math.min(1, eraserOpacity)) }),
  setEraserPreset: (eraserPreset) => set({ eraserPreset, activeTool: 'eraser' }),
  setTextFontFamily: (textFontFamily) => set({ textFontFamily }),
  setTextFontSize: (textFontSize) => set({ textFontSize: Math.max(8, Math.min(400, Math.round(textFontSize))) }),
  setTextBold: (textBold) => set({ textBold }),
  setTextItalic: (textItalic) => set({ textItalic }),
  setActiveSelectionPoly: (activeSelectionPoly, activeSelectionInverted = false, polys, record = true) =>
    set((s) => {
      const valid = activeSelectionPoly && activeSelectionPoly.length >= 3;
      const nextPolys = polys?.length ? polys : valid ? [activeSelectionPoly] : null;
      const inverted = valid ? Boolean(activeSelectionInverted) : false;
      if (
        s.activeSelectionPoly === activeSelectionPoly &&
        s.activeSelectionPolys === nextPolys &&
        s.activeSelectionInverted === inverted
      ) return s;
      const selection = { activeSelectionPoly, activeSelectionPolys: nextPolys, activeSelectionInverted: inverted };
      if (!record) return selection;
      return { ...selection, undoStack:pushHistory(s.undoStack,{...makeSnapshot(s),selectionOnly:true}), redoStack:[] };
    }),
  requestInvertSelection: () =>
    set((s) => (s.activeSelectionPoly && s.activeSelectionPoly.length >= 3 ? { invertSelectionTrigger: s.invertSelectionTrigger + 1 } : s)),
  setShapeFilled: (shapeFilled) => set({ shapeFilled }),
  setPolygonSides: (polygonSides) => set({ polygonSides: Math.max(3, Math.min(16, Math.round(polygonSides))) }),
  setGradientMode: (gradientMode) => set({ gradientMode }),
  setGradientToTransparent: (gradientToTransparent) => set({ gradientToTransparent }),
  setBucketReference: (bucketReference) => set({ bucketReference }),
  setBucketTolerance: (bucketTolerance) => set({ bucketTolerance: Math.max(0, Math.min(150, bucketTolerance)) }),
  setWandExpand: (value) => set({ wandExpand: Math.max(0, Math.min(4, Math.round(value))) }),
  setWandCloseGap: (value) => set({ wandCloseGap: Math.max(0, Math.min(48, Math.round(value))) }),
  setBucketExpand: (bucketExpand) => set({ bucketExpand: Math.max(0, Math.min(4, bucketExpand)) }),
  setBucketCloseGap: (bucketCloseGap) => set({ bucketCloseGap: Math.max(0, Math.min(48, Math.round(bucketCloseGap))) }),
  bucketProbe: null,
  setBucketProbe: (bucketProbe) => set({bucketProbe}),
  setBucketBehind: (bucketBehind) => set({ bucketBehind }),
  setEncloseMode: (encloseMode) => set({ encloseMode }),
  setEncloseBridgeLines: (encloseBridgeLines) => set({ encloseBridgeLines }),
  setEncloseAutoRescueGap: (encloseAutoRescueGap) => set({ encloseAutoRescueGap }),
  requestAutoFillSilhouette: () => set((s) => ({ autoFillSilhouetteTrigger: s.autoFillSilhouetteTrigger + 1 })),
  setLiquifyMode: (liquifyMode) => set({ liquifyMode }),
  setLiquifySize: (liquifySize) => set({ liquifySize: Math.max(20, Math.min(300, Math.round(liquifySize))) }),
  setLiquifyStrength: (liquifyStrength) => set({ liquifyStrength: Math.max(10, Math.min(100, Math.round(liquifyStrength))) }),
} satisfies Partial<HarmonyState>);
