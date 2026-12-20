import { prepareZoom } from './prepareZoom';
import { stepView, wheelPreview } from './wheelPreview';
import type { useStageSurfaces } from './useStageSurfaces';
import type { useStageScene } from './useStageScene';
import { useLayoutEffect, useRef, useEffect, useCallback } from 'react';
import { useHarmonyStore } from '../../store/useHarmonyStore';
import { stageViewFrame } from './viewFrame';
type Inputs = {
  surfaces: Pick<ReturnType<typeof useStageSurfaces>, 'containerRef' | 'canvasRef' | 'canvasRecoveryKey' | 'imageTick' | 'containerRectRef' | 'layerBitmapCacheRef'>;
  scene: Pick<ReturnType<typeof useStageScene>, 'infiniteCanvas' | 'zoom' | 'graphics' | 'isEcoMode'>;
};

export function useStageNavigation({ surfaces, scene }: Inputs) {
  const { containerRef, canvasRef, canvasRecoveryKey } = surfaces;
  const latest=useRef({surfaces,scene});
  latest.current={surfaces,scene};
  const { infiniteCanvas, zoom } = scene;

  const sceneId = useHarmonyStore(s => s.activeSceneId);
  useLayoutEffect(() => {
    const panel = containerRef.current;
    const s = useHarmonyStore.getState();
    if (!panel || !sceneId || s.infiniteCanvas || s.activeSceneId !== sceneId) return;
    const fit = () => {
      if (!panel.clientWidth || !panel.clientHeight) return false;
      const zoom = Math.min(.55, .94 * panel.clientWidth / s.canvasWidth,
        .94 * panel.clientHeight / s.canvasHeight);
      useHarmonyStore.setState({ zoom, panX: 0, panY: 0, rotation: 0 });
      return true;
    };
    if (fit()) return;
    const observer = new ResizeObserver(() => { if (fit()) observer.disconnect(); });
    observer.observe(panel);
    return () => observer.disconnect();
  }, [sceneId, containerRef]);

  const zoomAnchor = useRef<{
    mx: number;
    my: number;
    dx: number;
    dy: number;
    panX: number;
    panY: number;
    zoom: number;
  } | null>(null);
  const zoomAtCursor = useCallback((clientX: number, clientY: number, factor: number) => {
    const s = useHarmonyStore.getState();
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect || !(s.zoom > 0) || !Number.isFinite(s.zoom)) return;
    const mx = clientX - (rect.left + rect.width / 2);
    const my = clientY - (rect.top + rect.height / 2);
    const requested = s.zoom * factor;
    if (!s.infiniteCanvas) {
      zoomAnchor.current = null;
      const next=stepView(s,mx,my,factor);
      if(Number.isFinite(next.zoom) && next.zoom!==s.zoom) useHarmonyStore.setState(next);
      return;
    }
    if (!(requested > 0) || !Number.isFinite(requested) || requested === s.zoom) return;
    const a = zoomAnchor.current;
    const same = a && a.mx === mx && a.my === my && a.zoom === s.zoom && a.panX === s.panX && a.panY === s.panY;
    const dx = same ? a.dx : (mx - s.panX) / s.zoom;
    const dy = same ? a.dy : (my - s.panY) / s.zoom;
    const x = mx - dx * requested;
    const y = my - dy * requested;
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    zoomAnchor.current = { mx, my, dx, dy, panX: x, panY: y, zoom: requested };
    // Update pan and zoom together to keep the anchor stable.
    useHarmonyStore.setState({ zoom: requested, panX: x, panY: y });
  }, []);

  function zoomPercent() {
    if (!infiniteCanvas) return Math.round(zoom * 100);
    if (zoom >= 0.0001 && zoom < 10000) return Number((zoom * 100).toPrecision(6));
    // Shift the decimal exponent without overflowing zoom * 100.
    const [mantissa, exponent] = zoom.toExponential(5).split('e');
    return Number(mantissa) + 'e' + (Number(exponent) + 2);
  }

  // Wheel bursts (touchpad) accumulate multiplicatively and apply at
  // most twice per frame via stageViewFrame; the total zoom factor and
  // the final cursor anchor are preserved. The apply callback reads and
  // clears the accumulator, so a leading apply consumes only the factor
  // accumulated so far and later events start a fresh trailing factor.
  const pendingWheel = useRef<{ factor: number; clientX: number; clientY: number } | null>(null);

  // Native non-passive wheel listener for smooth Zoom-to-Cursor (zero Chromium passive warnings!)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const preview = containerRef.current && wheelPreview(canvas,containerRef.current,(target,done,current)=>prepareZoom(latest,canvas,target,done,current));
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const infinite = useHarmonyStore.getState().infiniteCanvas;
      if (!e.deltaY) return;
      // Reciprocal steps for opposite deltas, including fractional touchpad input.
      const unit = e.deltaMode === 1 ? 1 / 3 : e.deltaMode === 2 ? 1 : 1 / 100;
      const factor = infinite ? Math.pow(1.1, -e.deltaY * unit) : e.deltaY < 0 ? 1.1 : 1 / 1.1;
      if (preview?.step(e,factor)) return;
      const pending = pendingWheel.current;
      if (pending) {
        pending.factor *= factor;
        pending.clientX = e.clientX;
        pending.clientY = e.clientY;
      } else {
        pendingWheel.current = { factor, clientX: e.clientX, clientY: e.clientY };
      }
      stageViewFrame.queue('wheel-zoom', () => {
        const next = pendingWheel.current;
        pendingWheel.current = null;
        if (next) zoomAtCursor(next.clientX, next.clientY, next.factor);
      });
    };
    canvas.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      preview?.dispose();
      canvas.removeEventListener('wheel', onWheel);
    };
  }, [canvasRecoveryKey, zoomAtCursor]);

  return { zoomAtCursor, zoomPercent };
}
