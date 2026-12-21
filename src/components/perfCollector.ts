import { memoryGovernorStats, memoryReport } from '../utils/memoryGovernor';
import { liveTiles, penUpStats } from '../tiles/paintStats';
import { readBackdropTiles } from './canvas/tileBackdrop';
import { useHarmonyStore } from '../store/useHarmonyStore';
import { observeStage } from '../utils/stageMeter';

// Background performance collection: runs from app start, monitor open or
// closed, so pressing F9 shows the history already collected instead of
// starting from zero. Closed mode is cheap by design: it measures in 1s
// bursts every 4s instead of holding a perpetual rAF loop (the only one in
// an idle editor, waking the compositor at refresh rate forever), with no
// per-frame logging and no monitorSample IPC, so the GPU PowerShell worker in the
// main process is never spawned (and expires within seconds of closing).
// Long-task and stage peaks keep accumulating between bursts, so the worst
// stall still surfaces on open. CPU/GPU/RAM samples and continuous 1s
// sampling resume as soon as the monitor opens.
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
let wakeCollector: (() => void) | undefined;
// Sleep between closed-mode bursts: 1s measuring, 3s asleep = 25% of the
// rAF wakeups, and a 60-sample history spanning ~4 minutes instead of 1.
const CLOSED_SLEEP_MS = 3000;

export function setPerfMonitorOpen(open:boolean) {
  monitorOpen = open;
  if (open) wakeCollector?.();
}
export function getPerfSnapshot() { return snapshot; }
export function subscribePerf(listener:() => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function startPerfCollector() {
  if (started) return;
  started = true;
  const meter = observeStage();
  let request = 0, pending = false, sleepTimer = 0;
  let start = performance.now(), last = start, frames = 0, gap = 0;
  let block = 0, pauses = 0;
  let nextContext=0, lastScene:string|undefined;
  const steps=['','Cena','Composição','Pincel','Borracha','Reprodução de traços','Sobreposições'];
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
    let layers=0, masks=0, effects=0;
    for (const layer of state.layers) {
      if(layer.visible && layer.adjustment)effects++;
      if (layer.type!=='drawing') continue;
      layers++;
      if (layer.maskLayerId || layer.clippingMask) masks++;
    }
    const size=state.infiniteCanvas?'Tela infinita':state.canvasWidth+' × '+state.canvasHeight;
    const scene=size+' · '+layers+(layers===1?' camada':' camadas')+(masks?' · '+masks+' com máscara':'');
    const log=window.harmonyAPI?.logEvent;
    // Reuse existing sampling windows. With F9 closed, keep context only on
    // scene changes, stalls or a slow 30-second heartbeat.
    const detail=window.harmonyAPI?.logDiagnostic;
    if(detail && (now>=nextContext || state.activeSceneId!==lastScene || worst>=50 || longest>=100 || (hot?.peak??0)>=50)){
      nextContext=now+(monitorOpen?4000:30000);
      lastScene=state.activeSceneId;
      const memory=memoryReport(), tiles=readBackdropTiles();
      const ink=liveTiles.scene===state.activeSceneId && liveTiles.time && now-liveTiles.time<1200;
      detail('sample',[state.canvasWidth,state.canvasHeight,Number(!!state.infiniteCanvas),state.zoom,state.currentFrame,
        layers,masks,effects,state.undoStack.length,state.redoStack.length,fps,worst,longest,
        hot?steps.indexOf(hot.step):0,hot?.peak??-1,ink?liveTiles.count:-1,liveTiles.unique,liveTiles.full,
        tiles?.cached??-1,tiles?.updated??-1,memory.totalBytes,memory.budgetBytes,memoryGovernorStats().totalEvictedBytes,
        Number(!!state.postProcess?.enabled),Number(!!state.timelapseRecording),penUpStats.adopted,penUpStats.replay]);
    }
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
    if (!monitorOpen) {
      // Burst done: stop the rAF loop until the next closed-mode window.
      // block/meter keep accumulating via their observers meanwhile, so a
      // stall during sleep still lands in the next sample's peaks.
      cancelAnimationFrame(request);
      sleepTimer = window.setTimeout(() => {
        sleepTimer = 0;
        beginWindow();
        request = requestAnimationFrame(tick);
      }, CLOSED_SLEEP_MS);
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
  function beginWindow() { pauses = frames = gap = 0; last = start = performance.now(); }
  function reset() { meter.take(); block = 0; beginWindow(); }
  wakeCollector = () => {
    if (!sleepTimer) return;
    clearTimeout(sleepTimer);
    nextContext=0;
    sleepTimer = 0;
    beginWindow();
    request = requestAnimationFrame(tick);
  };
  document.addEventListener('visibilitychange', reset);
  request = requestAnimationFrame(tick);
  void request;
}
