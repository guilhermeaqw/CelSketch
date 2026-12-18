import type { Stroke } from '../types/harmony';
import { renderStroke } from './strokePainter';

export const rounds = 30;
const tasks = ['Pincel', 'Borracha', 'Composição'] as const;
export type Score = { task:typeof tasks[number]; median:number; p95:number; max:number };

export function runBenchmark(progress:(n:number)=>void, done:(result:Score[]|null)=>void) {
  const create = () => {
    const surface = document.createElement('canvas');
    surface.width = surface.height = 512;
    return surface;
  };
  const source = create(), output = create();
  const ink = source.getContext('2d'), target = output.getContext('2d');
  const stroke:Stroke = {
    id:'benchmark', swatchId:'', tool:'brush', preset:'sai_pen', artLayer:'LA',
    opacity:1, smoothing:0, color:'#265cbe', size:32,
    points:Array.from({length:240},(_,i)=>({
      x:16+i*2, y:256+Math.sin(i/12)*160,pressure:.6+.3*Math.sin(i/30)
    }))
  };
  const erase:Stroke = {...stroke,tool:'eraser',size:44};
  const measurements = tasks.map(()=>[] as number[]);
  let round = -2, frame = 0, stopped = false;
  function cancel() {
    stopped = true;
    cancelAnimationFrame(frame);
    source.width = output.width = 0;
  }
  function tick() {
    if (stopped) return;
    try {
      if (!ink || !target || ink.isContextLost() || target.isContextLost()) throw Error();
      ink.clearRect(0,0,512,512);
      const start = performance.now();
      renderStroke(ink,stroke);
      // Force pending pixels to be available. Each time includes a small readback.
      if (!ink.getImageData(16,256,1,1).data[3]) throw Error();
      const painted = performance.now();
      target.clearRect(0,0,512,512);
      target.globalAlpha = .65;
      for (let i=0;i<8;i++) target.drawImage(source,0,i*5);
      if (!target.getImageData(16,256,1,1).data[3]) throw Error();
      const composed = performance.now();
      renderStroke(ink,erase);
      if (ink.getImageData(16,256,1,1).data[3] > 20) throw Error();
      const erased = performance.now();
      if (round>=0) {
        measurements[0].push(painted-start);
        measurements[1].push(erased-composed);
        measurements[2].push(composed-painted);
      }
      round++;
      if (round<rounds) {
        if (round>0) progress(round);
        frame = requestAnimationFrame(tick);
        return;
      }
      cancel();
      done(tasks.map((task,i)=>{
        const sorted = measurements[i].sort((a,b)=>a-b);
        return { task, median:(sorted[14]+sorted[15])/2, p95:sorted[28], max:sorted[29] };
      }));
    } catch {
      cancel();
      done(null);
    }
  }
  frame = requestAnimationFrame(tick);
  return cancel;
}
