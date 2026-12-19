import { refineSample } from './refineSample';
import type { Point, DrawingLayer } from '../../types/harmony';
import { getActiveCameraLayer, getInterpolatedCamera, cameraViewToArtwork } from '../../utils/cameraUtils';
import { interpolatePressure } from './penPressure';

interface View {
  zoom:number; rotation:number; panX:number; panY:number; flipX:boolean;
  canvasWidth:number; canvasHeight:number; cameraViewMode:boolean;
  layers:DrawingLayer[]; currentFrame:number;
}

// Compute the inverse once per view change. Read the live bounds for each event.
export function createPointerMapper(v:View) {
  const zoom = Number.isFinite(v.zoom) && v.zoom > 0 ? v.zoom : .55;
  const panX = Number.isFinite(v.panX) ? v.panX : 0;
  const panY = Number.isFinite(v.panY) ? v.panY : 0;
  const angle = Number.isFinite(v.rotation) ? -v.rotation * Math.PI / 180 : 0;
  const cos = Math.cos(angle), sin = Math.sin(angle);
  const layer = v.cameraViewMode && getActiveCameraLayer(v.layers);
  const camera = layer && getInterpolatedCamera(layer,v.currentFrame);
  return (clientX:number,clientY:number,rect:Pick<DOMRect,'left'|'top'|'width'|'height'>):Point => {
    const dx = clientX - (rect.left + rect.width/2) - panX;
    const dy = clientY - (rect.top + rect.height/2) - panY;
    const x = (dx*cos - dy*sin)/zoom * (v.flipX ? -1 : 1) + v.canvasWidth/2;
    const y = (dx*sin + dy*cos)/zoom + v.canvasHeight/2;
    return camera ? cameraViewToArtwork(x,y,camera,v.canvasWidth,v.canvasHeight) : {x,y};
  };
}

export function samplePointer(event:PointerEvent, map:(sample:PointerEvent)=>Point) {
  const samples=event.getCoalescedEvents?.();
  return samples?.length ? samples.map(map) : [map(event)];
}

/**
 * Estabilizador por tempo: o alpha histórico foi calibrado por amostra, então
 * o atraso em ms variava com a taxa da caneta (~65ms a 200Hz, ~217ms a 60Hz
 * no smoothing alto). Com elapsedMs nas amostras, o alpha é normalizado pelo
 * dt real: alpha(dt) = 1-(1-alpha_ref)^(dt/dt_ref), com dt_ref de 120Hz,
 * preservando a sensação atual numa taxa típica e igualando o atraso em ms
 * entre 60/120/200Hz. Sem elapsedMs, o comportamento é o histórico.
 * dt é limitado a 100ms (pausa/jank não vira salto total; o idle stabilizer
 * já alcança o cursor parado) e dt<=0 (timestamps duplicados, ex.: cursor
 * parado gerando eventos) usa o passo de referência histórico, para a ponta
 * continuar alcançando o cursor e não descartar a forma do traço.
 */
export const STABILIZER_DT_REF_MS = 1000 / 120;
const PRESSURE_ALPHA_REF = .35;

export function stabilizerAlphaRef(smoothing:number) {
  return smoothing > 0 ? Math.max(.06, Math.pow(1 - smoothing / 100, 1.65)) : 1;
}

export function timeNormalizedAlpha(alphaRef:number, dtMs:number|undefined) {
  if (dtMs === undefined || !Number.isFinite(dtMs)) return alphaRef;
  if (dtMs <= 0) return alphaRef;
  const dt = Math.min(dtMs, 100);
  return 1 - Math.pow(1 - alphaRef, dt / STABILIZER_DT_REF_MS);
}

// Only mutate the in-progress stroke. The stabilizer tip moves even below the emission threshold.
export function appendSamples(points:Point[], samples:Point[], smoothing:number, tip:Point|null, zoom=0) {
  let last = points[points.length-1];
  const alphaRef = stabilizerAlphaRef(smoothing);
  let prevElapsed = tip?.elapsedMs ?? last?.elapsedMs;
  for (const raw of samples) {
    const sample=zoom>0 ? refineSample(points,raw,zoom) : raw;
    let next = sample;
    if (smoothing > 0) {
      const from = tip ?? last ?? sample;
      const dt = sample.elapsedMs !== undefined && prevElapsed !== undefined
        ? sample.elapsedMs - prevElapsed : undefined;
      const alpha = timeNormalizedAlpha(alphaRef, dt);
      next = {
        x:from.x+(sample.x-from.x)*alpha,
        y:from.y+(sample.y-from.y)*alpha,
        pressure:interpolatePressure(from.pressure ?? 1,sample.pressure ?? 1,
          timeNormalizedAlpha(PRESSURE_ALPHA_REF, dt))
      };
      if(sample.elapsedMs!==undefined)next.elapsedMs=sample.elapsedMs;
      tip = next;
    }
    prevElapsed = sample.elapsedMs;
    if (!last || Math.hypot(next.x-last.x,next.y-last.y) >= (smoothing > 0 ? .75 : .6)/Math.max(1,zoom)) {
      points.push(next);
      last=next;
    }
  }
  return tip;
}
