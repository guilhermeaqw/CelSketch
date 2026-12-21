import { useCallback, useEffect, useMemo } from 'react';
import { useHarmonyStore } from '../../store/useHarmonyStore';
import { renderFrameToCanvas, type CaptureRaster } from '../../utils/canvasRenderer';
import { thumbnailSource } from '../../utils/layerBitmapGovernor';
import { independentOfImages } from '../../utils/strokeAssets';
import { getEffectiveCelSourceFrame } from '../../utils/frameIndex';
import { frameSlices } from '../../utils/frameRenderer';

import {appendFrame,currentReel,flushRecording as flushCopies} from '../../store/recordings';
import {createDeferredWork, isDrawingNow} from '../../utils/deferredWork';

// Cada pen-up enfileira um snapshot imutável (referências, barato), mas a
// renderização+JPEG de cada quadro é trabalho adiado: o runner só acorda
// depois de quiet sem traço novo, numa fatia de idle, um quadro por fatia,
// nunca com a caneta no papel. Nenhum quadro é descartado nem reordenado:
// coalesce é do despertar, não dos frames do timelapse. flushRecording()
// (trocar de cena, fechar, exportar) drena a fila já, sem quiet/idle.
type CaptureJob = { id: string | undefined; run: () => Promise<void>; done: () => void };
const queue: CaptureJob[] = [];
let running = false;
let flushing = false;
let flushWaiters: Array<() => void> = [];

const gate = createDeferredWork(() => { void pump(); }, {
  quietMs: 250,
  maxWaitMs: 2000,
  idleTimeoutMs: 500
});

async function pump(): Promise<void> {
  if (running) return;
  const job = queue[0];
  if (!job) return;
  running = true;
  try {
    await job.run();
  } catch (error) {
    console.error(error);
    if (currentReel() === job.id) useHarmonyStore.setState({timelapseRecording:false});
  } finally {
    queue.shift();
    job.done();
    running = false;
  }
  if (queue.length) {
    if (flushing) void pump();
    // Próximo quadro na próxima fatia de idle; se um traço novo já
    // reagendou o quiet, respeita esse adiamento.
    else if (!gate.pending()) gate.schedule(0);
  } else if (flushing) {
    flushing = false;
    const waiters = flushWaiters;
    flushWaiters = [];
    waiters.forEach(resolve => resolve());
  }
}

export const flushRecording = async () => {
  if (queue.length || running) {
    flushing = true;
    gate.cancel();
    const drained = new Promise<void>(resolve => flushWaiters.push(resolve));
    void pump();
    await drained;
  }
  await flushCopies();
};

function captureState() {
  const {layers, currentFrame, canvasWidth, canvasHeight, projectName, timelapseRootDir, activeSceneId} = useHarmonyStore.getState();
  return {id:currentReel(),layers, currentFrame, canvasWidth, canvasHeight, projectName, timelapseRootDir, activeSceneId};
}

function createRecorder() {
  const raster: CaptureRaster = {
    source(layer, strokes, frame, width, height) {
      if (!strokes.length || !independentOfImages(strokes)) return;
      const sourceFrame = getEffectiveCelSourceFrame(layer, frame) || frame;
      return thumbnailSource(layer.id, sourceFrame, strokes, width, height);
    }
  };

  const nextSteps = new Map<string, number>();

  let buffers: { src: HTMLCanvasElement; snap: HTMLCanvasElement } | null = null;
  let intermediate: HTMLCanvasElement | undefined;
  let releaseTimer: number | undefined;

  function release() {
    raster.strokes = undefined;
    if (intermediate) {
      intermediate.width = intermediate.height = 0;
      intermediate = undefined;
    }
    if (buffers) {
      buffers.src.width = buffers.snap.width = 0;
      buffers = null;
    }
  }

  async function capture(s: ReturnType<typeof captureState>) {
    const { src, snap } = buffers ??= {
      src: document.createElement('canvas'),
      snap: document.createElement('canvas')
    };
    window.clearTimeout(releaseTimer);
    if (s.canvasWidth * s.canvasHeight > 1920 * 1080) {
      // Full-res render of a large page was one synchronous block inside
      // the idle slice (every layer repainted + composited at 4K before
      // the 960px downscale). Slice it like the project preview does:
      // same pixels, ~3ms pieces, pausing while the pen is down again.
      // Small pages keep the synchronous path and its incremental raster.
      const slices = frameSlices(src, s.layers, s.currentFrame, s.canvasWidth, s.canvasHeight,
        '#ffffff', true, null, raster, undefined, true);
      for (const _ of slices) {
        do {
          await new Promise<void>(resolve => window.setTimeout(resolve, isDrawingNow() && !flushing ? 80 : 0));
        } while (isDrawingNow() && !flushing);
      }
    } else {
      renderFrameToCanvas(src, s.layers, s.currentFrame, s.canvasWidth, s.canvasHeight, '#ffffff', true, null, raster);
    }
    const scale = Math.min(1, 960 / Math.max(s.canvasWidth,s.canvasHeight));
    const width = Math.max(1, Math.round(s.canvasWidth * scale));
    const height = Math.max(1, Math.round(s.canvasHeight * scale));
    if (snap.width !== width) snap.width = width;
    if (snap.height !== height) snap.height = height;
    const sctx = snap.getContext('2d');
    if (sctx) {
      // A direct 4:1 reduction can skip fine marks even with high-quality sampling.
      let source = src;
      if (scale < 0.5) {
        intermediate ??= document.createElement('canvas');
        if (intermediate.width !== width * 2) intermediate.width = width * 2;
        if (intermediate.height !== height * 2) intermediate.height = height * 2;
        const mid = intermediate.getContext('2d');
        if (mid) {
          mid.drawImage(src, 0, 0, intermediate.width, intermediate.height);
          source = intermediate;
        }
      }
      sctx.drawImage(source, 0, 0, width, height);
      const blob=await new Promise<Blob|null>(resolve=>snap.toBlob(resolve,'image/jpeg',0.82));
      if(!blob || !s.id)throw Error('Falha na captura');
      await appendFrame(s.id,blob);
      if (s.timelapseRootDir && window.harmonyAPI?.writeFrameToDir) {
        const dataUrl=await new Promise<string>((resolve,reject)=>{
          const reader=new FileReader();
          reader.onload=()=>resolve(String(reader.result));
          reader.onerror=()=>reject(reader.error);
          reader.readAsDataURL(blob);
        });
        const safeScene = (s.projectName || 'Cena').replace(/[<>:"/\\|?*]+/g, '_').trim() || 'Cena';
        const dir = s.timelapseRootDir;
        const api = window.harmonyAPI;
        const key = dir + '::' + safeScene;
        // Serialize disk work only. Each capture already owns its encoded frame.
        await (async () => {
          const step = nextSteps.get(key) ?? await api.getNextStepNumber(dir, safeScene);
          const fileName = safeScene + '/step_' + String(step).padStart(4, '0') + '.jpg';
          const result=await api.writeFrameToDir(dir, fileName, dataUrl);
          if(!result.ok) {
            nextSteps.delete(key);
            throw Error(result.error);
          }
          nextSteps.set(key, step + 1);
        })().catch(()=>{if(useHarmonyStore.getState().timelapseRootDir!==dir)return;useHarmonyStore.setState({timelapseRootDir:null});window.alert('Falha ao copiar os quadros. A gravação local continua.')});
      }
    }
  }

  let ownJobs = 0;
  let disposed = false;

  return {
    schedule() {
      if (queue.length + (running ? 1 : 0) >= 90) {
        if (useHarmonyStore.getState().timelapseRecording) {
          useHarmonyStore.setState({timelapseRecording:false});
          window.alert('Gravação pausada. A fila de captura está cheia. Os quadros anteriores foram mantidos.');
        }
        return;
      }
      const snapshot = captureState();
      ownJobs++;
      queue.push({
        id: snapshot.id,
        run: async () => {
          try {
            await capture(snapshot);
          } finally {
            window.clearTimeout(releaseTimer);
            releaseTimer = window.setTimeout(release, 2000);
          }
        },
        done: () => {
          ownJobs--;
          if (disposed && !ownJobs) release();
        }
      });
      if (flushing) void pump();
      else gate.schedule();
    },
    dispose() {
      disposed = true;
      window.clearTimeout(releaseTimer);
      if (!ownJobs) release();
    }
  };
}

export function useTimelapseCapture(recording: boolean) {
  const recorder = useMemo(createRecorder, []);
  useEffect(() => recorder.dispose, [recorder]);
  return useCallback(() => {
    if (recording) recorder.schedule();
  }, [recording, recorder]);
}
