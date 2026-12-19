import { liveTiles } from '../tiles/paintStats';
import { readBackdropTiles } from './canvas/tileBackdrop';
import { useHarmonyStore } from '../store/useHarmonyStore';
import { observeStage } from '../utils/stageMeter';

// Background performance collection: runs from app start, monitor open or
// closed, so pressing F9 shows the history already collected instead of
// starting from zero. Closed mode is cheap by design: one rAF counter loop
// and one in-memory sample per second, but no log writes and no
// monitorSample IPC, so the GPU PowerShell worker in the main process is
// never spawned (and expires within seconds of closing). CPU/GPU/RAM
// samples resume as soon as the monitor opens.
export type PerfSample = {
  scene:string; pauses:number; available?:number; totalRam?:number;
  hot?:ReturnType<ReturnType<typeof observeStage>["take"]>[number];
  block:number; fps:number; gap:number;
  cpu:number|null; gpu:number|null; ram:number|null; accelerated?:boolean;
};
export type PerfSnapshot = {
  samples:PerfSample[]; totalSamples:number; stalls:number; slowest:number;
  peakHot:PerfSample['hot']; memoryPeak:number;
};

let snapshot:PerfSnapshot = { samples:[], totalSamples:0, stalls:0, slowest:0, peakHot:undefined, memoryPeak:0 };
const listeners = new Set<() => void>();
let started = false;
let monitorOpen = false;

export function setPerfMonitorOpen(open:boolean) { monitorOpen = open; }
export function getPerfSnapshot() { return snapshot; }
export function subscribePerf(listener:() => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function startPerfCollector() {
  if (started) return;
  started = true;
  const meter = observeStage();
  let request = 0, pending = false;
  let start = performance.now(), last = start, frames = 0, gap = 0;
  let block = 0, pauses = 0;
  const observer = new PerformanceObserver(list => {
    for (const task of list.getEntries()) if (!document.hidden) block = Math.max(block, task.duration);
  });
  if (PerformanceObserver.supportedEntryTypes.includes('longtask')) observer.observe({entryTypes:['longtask']});
  function tick(now:number) {
    request = requestAnimationFrame(tick);
    if (document.hidden) return;
    frames++;
    if (now-last >= 50) pauses++;
    gap = Math.max(gap, now-last);
    last = now;
    if (now-start < 1000 || pending) return;
    const fps = Math.round(frames*1000/(now-start)), worst = Math.round(gap);
    const longest = Math.round(block), count = pauses;
    pauses = 0;
    block = frames = gap = 0;
    start = now;
    const hot = meter.take().sort((a,b)=>b.peak-a.peak)[0];
    const state = useHarmonyStore.getState();
    let layers=0, masks=0;
    for (const layer of state.layers) {
      if (layer.type!=='drawing') continue;
      layers++;
      if (layer.maskLayerId || layer.clippingMask) masks++;
    }
    const size=state.infiniteCanvas?'Tela infinita':state.canvasWidth+' × '+state.canvasHeight;
    const scene=size+' · '+layers+(layers===1?' camada':' camadas')+(masks?' · '+masks+' com máscara':'');
    const log=window.harmonyAPI?.logEvent;
    if (monitorOpen) {
      if (hot) log?.('stage:'+hot.step.normalize('NFD').replace(/[^a-zA-Z]/g,''),hot.peak);
      log?.('frame:gap',worst);
      if (count) log?.('frame:pauses',count);
      if (worst >= 50) {
        if (liveTiles.time && now-liveTiles.time < 1100) log?.('tiles:live',liveTiles.partial?liveTiles.count:-1);
        const tiles = readBackdropTiles();
        log?.('tiles:cached', tiles?.cached ?? -1);
        if (tiles) log?.('tiles:updated', tiles.updated);
      }
    }
    pending = true;
    // Closed: skip the IPC entirely. Each monitorSample call refreshes the
    // main-process GPU PowerShell worker, so sampling while closed kept it
    // alive for the whole session.
    const sampled = monitorOpen
      ? Promise.resolve(window.harmonyAPI?.monitorSample?.()).catch(()=>undefined)
      : Promise.resolve(undefined);
    sampled.then(data => {
      pending = false;
      const sample:PerfSample = {
        scene, pauses:count, available:data?.availableRam, totalRam:data?.totalRam, hot,
        fps, block:longest, gap:worst, cpu:data?.cpu ?? null, gpu:data?.gpu ?? null,
        ram:data?.ram ?? null, accelerated:data?.accelerated
      };
      snapshot = {
        samples:[...snapshot.samples.slice(-59), sample],
        totalSamples:snapshot.totalSamples+1,
        stalls:snapshot.stalls+count,
        slowest:Math.max(snapshot.slowest,worst),
        peakHot:hot && hot.peak>=(snapshot.peakHot?.peak??0) ? hot : snapshot.peakHot,
        memoryPeak:Math.max(snapshot.memoryPeak,sample.ram??0),
      };
      for (const listener of listeners) listener();
    });
  }
  function reset() { meter.take(); pauses = block = 0; last = start = performance.now(); frames = gap = 0; }
  document.addEventListener('visibilitychange', reset);
  request = requestAnimationFrame(tick);
  void request;
}
