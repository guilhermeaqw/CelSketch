import type { HarmonyState } from '../store/types';
import { useHarmonyStore } from '../store/useHarmonyStore';
import { paperColor } from '../utils/canvasPaper';
import { exportImages } from '../utils/layerResolver';
import { exportPngSequence, exportGifAnimation, exportVideoAnimation } from '../utils/exporter';

// Animation only: a still frame (PNG/JPEG/PSD) is saved through Salvar como.
export type ExportFormat = 'png_seq' | 'gif' | 'mp4';
export const canceledMessage = 'Exportação cancelada.';

type ExportRequest = Pick<HarmonyState,
  'layers' | 'canvasWidth' | 'canvasHeight' | 'postProcess' | 'projectName' | 'fps'
> & {
  format: ExportFormat;
  safeStart: number;
  safeEnd: number;
  transparentBg: boolean | null;
  gifOptimization: number;
};

interface ExportFeedback {
  setBusy(value: boolean): void;
  setIsError(value: boolean): void;
  setStatus(message: string): void;
}

export async function runModalExport(
  { format, layers, canvasWidth, canvasHeight, postProcess, projectName,
    fps, safeStart, safeEnd, transparentBg, gifOptimization }: ExportRequest,
  { setBusy, setIsError, setStatus }: ExportFeedback
) {
  setBusy(true);
  setIsError(false);
  const images=exportImages();
  const state = useHarmonyStore.getState();
  const dpi = state.openScenes.find(scene => scene.id === state.activeSceneId)?.dpi;
  setStatus('Preparando exportação...');
  try {
    if (format === 'png_seq') {
      const res = await exportPngSequence(
        layers,
        safeStart,
        safeEnd,
        canvasWidth,
        canvasHeight,
        projectName,
        setStatus,
        transparentBg ?? ((frame:number)=>paperColor(state,frame)),
        postProcess,
        dpi
      );
      if (res.error) {
        setIsError(true);
        setStatus(`Erro: ${res.error}`);
      } else {
        setStatus(res.canceled ? canceledMessage : `${res.count} frames PNG exportados!`);
      }
    } else if (format === 'gif') {
      const res = await exportGifAnimation(
        layers,
        safeStart,
        safeEnd,
        fps,
        canvasWidth,
        canvasHeight,
        projectName,
        setStatus,
        postProcess,
        gifOptimization
      );
      if (res.error) {
        setIsError(true);
        setStatus(`Erro: ${res.error}`);
      } else if (res.canceled) {
        setStatus(canceledMessage);
      } else {
        const sizeLabel = res.byteLength
          ? res.byteLength >= 1024 * 1024
            ? ` (${(res.byteLength / (1024 * 1024)).toFixed(2)} MB)`
            : ` (${Math.max(1, Math.round(res.byteLength / 1024))} KB)`
          : '';
        setStatus(`GIF animado exportado!${sizeLabel}`);
      }
    } else if (format === 'mp4') {
      const res = await exportVideoAnimation(
        layers,
        safeStart,
        safeEnd,
        fps,
        canvasWidth,
        canvasHeight,
        projectName,
        setStatus,
        postProcess
      );
      if (res.error) {
        setIsError(true);
        setStatus(`Erro: ${res.error}`);
      } else {
        setStatus(res.canceled ? canceledMessage : 'Vídeo exportado!');
      }
    }
  } catch (err: any) {
    console.error(err);
    setIsError(true);
    setStatus(err?.message ? `Falha: ${err.message}` : 'Falha na exportação.');
  } finally {
    images.release();
    setBusy(false);
  }
}
