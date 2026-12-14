import { useCallback, useEffect, useMemo } from 'react';
import { useHarmonyStore } from '../../store/useHarmonyStore';
import { renderFrameToCanvas } from '../../utils/canvasRenderer';

type PushFrame = (dataUrl: string) => void;

function createRecorder() {
  const pending = new Set<number>();
  const nextSteps = new Map<string, number>();
  let writes = Promise.resolve();
  let buffers: { src: HTMLCanvasElement; snap: HTMLCanvasElement } | null = null;
  let releaseTimer: number | undefined;

  function release() {
    if (buffers) {
      buffers.src.width = buffers.snap.width = 0;
      buffers = null;
    }
  }

  function capture(pushTimelapseFrame: PushFrame) {
    const s = useHarmonyStore.getState();
    const { src, snap } = buffers ??= {
      src: document.createElement('canvas'),
      snap: document.createElement('canvas')
    };
    window.clearTimeout(releaseTimer);
    releaseTimer = window.setTimeout(release, 2000);
    renderFrameToCanvas(src, s.layers, s.currentFrame, s.canvasWidth, s.canvasHeight, '#ffffff');
    const scale = Math.min(1, 960 / s.canvasWidth);
    const width = Math.round(s.canvasWidth * scale);
    const height = Math.round(s.canvasHeight * scale);
    if (snap.width !== width) snap.width = width;
    if (snap.height !== height) snap.height = height;
    const sctx = snap.getContext('2d');
    if (sctx) {
      sctx.drawImage(src, 0, 0, snap.width, snap.height);
      const dataUrl = snap.toDataURL('image/jpeg', 0.82);
      pushTimelapseFrame(dataUrl);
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
      const timer = window.setTimeout(() => {
        pending.delete(timer);
        capture(push);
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
