import { getSelectionBounds } from '../utils/selectionUtils';
import { commitFilteredSelection } from './applySelectionFilter';
import { useEffect, useRef, useState } from 'react';
import { useHarmonyStore } from '../store/useHarmonyStore';
import { buildLevelsLut, type LevelsAdjustment } from '../utils/levelsUtils';
import { exportImages, getEffectiveFrameStrokes } from '../utils/layerResolver';
import { renderStroke } from '../utils/canvasRenderer';
import { levelsAsync } from '../utils/levelsAsync';

export function useLevelsApply(open:boolean) {
  const task = useRef<AbortController | null>(null);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  function cancel() {
    task.current?.abort();
    task.current = null;
    setBusy(false);
  }
  useEffect(() => {
    setBusy(false);
    setError('');
    return cancel;
  },[open]);

  async function apply(cfg:LevelsAdjustment, close:()=>void) {
    if (task.current) return;
    const start = useHarmonyStore.getState();
    const layer = start.layers.find(l=>l.id===start.activeLayerId);
    if (!layer || layer.locked) return;
    const job = task.current = new AbortController();
    setBusy(true);
    setError('');
    const source = document.createElement('canvas');
    const images = exportImages();
    const valid = () => {
      const s = useHarmonyStore.getState();
      if (job.signal.aborted || !s.levelsModalOpen || s.activeSceneId !== start.activeSceneId ||
          s.activeSelectionPoly !== start.activeSelectionPoly || s.activeSelectionPolys !== start.activeSelectionPolys ||
          s.activeSelectionInverted !== start.activeSelectionInverted || s.currentFrame !== start.currentFrame || s.canvasWidth !== start.canvasWidth ||
          s.canvasHeight !== start.canvasHeight || s.activeLayerId !== layer.id ||
          s.layers.find(l=>l.id===layer.id) !== layer) throw Error('Target changed');
    };
    try {
      source.width = start.canvasWidth;
      source.height = start.canvasHeight;
      const ctx = source.getContext('2d',{willReadFrequently:true});
      if (!ctx) throw Error('Canvas unavailable');
      const polys = start.activeSelectionPoly && start.activeSelectionPoly.length >= 3 ?
        start.activeSelectionPolys?.length ? start.activeSelectionPolys : [start.activeSelectionPoly] : null;
      const inverted = start.activeSelectionInverted;
      const bounds = polys && getSelectionBounds(polys,inverted,source.width,source.height);
      const x = Math.max(0,Math.floor(bounds?.minX ?? 0)-2);
      const y = Math.max(0,Math.floor(bounds?.minY ?? 0)-2);
      const cut = polys && bounds ? {polys,inverted,x,y,
        w:Math.min(source.width-x,Math.ceil(bounds.maxX-x)+4),
        h:Math.min(source.height-y,Math.ceil(bounds.maxY-y)+4)} : undefined;
      if (!cut || cut.w<=0 || cut.h<=0) throw Error('Invalid selection');
      const frame = start.currentFrame;
      const strokes = getEffectiveFrameStrokes(layer, frame);
      if (!strokes.length) return close();
      await images.prepareFrame([layer],frame);
      await images.preload([layer],frame,frame,true);
      valid();
      ctx.clearRect(0,0,source.width,source.height);
      let deadline = performance.now()+5;
      for (const stroke of strokes) {
        renderStroke(ctx,stroke);
        if (performance.now()>deadline) {
          await new Promise(requestAnimationFrame);
          valid();
          deadline = performance.now()+5;
        }
      }
      if (ctx.isContextLost()) throw Error('Lost layer');
      const url = await levelsAsync(source,buildLevelsLut(cfg),job.signal,cut);
      valid();
      commitFilteredSelection(start.addStrokesBatch, 'lvl', cut.polys, inverted, url, x, y, cut.w, cut.h);
      close();
    } catch {
      if (!job.signal.aborted) setError('Não foi possível aplicar. Confira a camada e tente novamente.');
    } finally {
      images.release();
      source.width = 0;
      if (task.current === job) {
        task.current = null;
        setBusy(false);
      }
    }
  }
  return {apply,busy,cancel,error};
}
