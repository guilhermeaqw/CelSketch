import { useCallback, useEffect, useMemo } from 'react';
import { useHarmonyStore } from '../../store/useHarmonyStore';
import { renderFrameToCanvas, type CaptureRaster } from '../../utils/canvasRenderer';

type PushFrame = (dataUrl: string) => void;

function captureState() {
  const {layers, currentFrame, canvasWidth, canvasHeight, projectName, timelapseRootDir, activeSceneId} = useHarmonyStore.getState();
  return {layers, currentFrame, canvasWidth, canvasHeight, projectName, timelapseRootDir, activeSceneId};
}

function createRecorder() {
  const raster: CaptureRaster = {};
  const pending = new Set<number>();
  const nextSteps = new Map<string, number>();
  let writes = Promise.resolve();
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

  function capture(pushTimelapseFrame: PushFrame, s: ReturnType<typeof captureState>) {
    const { src, snap } = buffers ??= {
      src: document.createElement('canvas'),
      snap: document.createElement('canvas')
    };
    window.clearTimeout(releaseTimer);
    releaseTimer = window.setTimeout(release, 2000);
    renderFrameToCanvas(src, s.layers, s.currentFrame, s.canvasWidth, s.canvasHeight, '#ffffff', true, null, raster);
    const scale = Math.min(1, 960 / s.canvasWidth);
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
      const dataUrl = snap.toDataURL('image/jpeg', 0.82);
      if (useHarmonyStore.getState().activeSceneId === s.activeSceneId) pushTimelapseFrame(dataUrl);
      if (s.timelapseRootDir && window.harmonyAPI?.writeFrameToDir) {
        const safeScene = (s.projectName || 'Cena').replace(/[<>:"/\\|?*]+/g, '_').trim() || 'Cena';
        const dir = s.timelapseRootDir;
        const api = window.harmonyAPI;
        const key = dir + '::' + safeScene;
        // Serialize disk work only. Each capture already owns its encoded frame.
        writes = writes.then(async () => {
          const step = nextSteps.get(key) ?? Math.max(1,
            await (api.getNextStepNumber?.(dir, safeScene).catch(() => 1) ?? 1)
          );
          nextSteps.set(key, step + 1);
          const fileName = safeScene + '/step_' + String(step).padStart(4, '0') + '.jpg';
          await api.writeFrameToDir(dir, fileName, dataUrl);
        }).catch(() => {});
      }
    }
  }

  return {
    schedule(push: PushFrame) {
      const snapshot = captureState();
      const timer = window.setTimeout(() => {
        pending.delete(timer);
        capture(push, snapshot);
      }, 20);
      pending.add(timer);
    },
    dispose() {
      for (const timer of pending) window.clearTimeout(timer);
      pending.clear();
      window.clearTimeout(releaseTimer);
      release();
    }
  };
}

export function useTimelapseCapture(recording: boolean, push: PushFrame) {
  const recorder = useMemo(createRecorder, []);
  useEffect(() => recorder.dispose, [recorder]);
  return useCallback(() => {
    if (recording) recorder.schedule(push);
  }, [recording, push, recorder]);
}
