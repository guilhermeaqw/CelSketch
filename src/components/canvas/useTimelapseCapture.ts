import { useCallback, useEffect, useMemo } from 'react';
import { useHarmonyStore } from '../../store/useHarmonyStore';
import { renderFrameToCanvas, type CaptureRaster } from '../../utils/canvasRenderer';

import {appendFrame,currentReel,flushRecording as flushCopies} from '../../store/recordings';

let queued=Promise.resolve();
let backlog=0;
export const flushRecording=async()=>{await queued;await flushCopies();};

function captureState() {
  const {layers, currentFrame, canvasWidth, canvasHeight, projectName, timelapseRootDir, activeSceneId} = useHarmonyStore.getState();
  return {id:currentReel(),layers, currentFrame, canvasWidth, canvasHeight, projectName, timelapseRootDir, activeSceneId};
}

function createRecorder() {
  const raster: CaptureRaster = {};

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
    releaseTimer = window.setTimeout(release, 2000);
    renderFrameToCanvas(src, s.layers, s.currentFrame, s.canvasWidth, s.canvasHeight, '#ffffff', true, null, raster);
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

  return {
    schedule() {
      if(backlog>=90){
        if(useHarmonyStore.getState().timelapseRecording){
          useHarmonyStore.setState({timelapseRecording:false});
          window.alert('Gravação pausada. A fila de captura está cheia. Os quadros anteriores foram mantidos.');
        }
        return;
      }
      backlog++;
      const snapshot=captureState();
      queued=queued.then(async()=>{
        await new Promise<void>(resolve=>window.setTimeout(resolve,0));
        await capture(snapshot);
      }).catch(error=>{
        console.error(error);
        if(currentReel()===snapshot.id) useHarmonyStore.setState({timelapseRecording:false});
      }).finally(()=>{backlog--});
    },
    dispose() {
      window.clearTimeout(releaseTimer);
      void queued.then(release);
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
