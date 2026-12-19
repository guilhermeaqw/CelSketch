import type { HarmonyState } from '../store/types';
import { useHarmonyStore } from '../store/useHarmonyStore';
import { withPngDensity } from '../utils/pngDensity';
import { paperColor } from '../utils/canvasPaper';
import { exportImages } from '../utils/layerResolver';
import { renderFrameToCanvas } from '../utils/canvasRenderer';
import { exportPngSequence, exportGifAnimation, exportVideoAnimation } from '../utils/exporter';
import { exportPsdFrame } from '../utils/psdExport';

export type ExportFormat = 'png' | 'png_seq' | 'gif' | 'mp4' | 'psd';
export const canceledMessage = 'Exportação cancelada.';

type ExportRequest = Pick<HarmonyState,
  'layers' | 'currentFrame' | 'canvasWidth' | 'canvasHeight' | 'postProcess' | 'projectName' | 'fps'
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
  { format, layers, currentFrame, canvasWidth, canvasHeight, postProcess, projectName,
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
    if (format === 'png') {
      await images.preload(layers, currentFrame, currentFrame);
      const offscreen = document.createElement('canvas');
      renderFrameToCanvas(
        offscreen,
        layers,
        currentFrame,
        canvasWidth,
        canvasHeight,
        transparentBg===null ? paperColor(state) : transparentBg ? null : '#ffffff',
        true,
        postProcess
      );
      const dataUrl = withPngDensity(offscreen.toDataURL('image/png'), dpi);
      const pad = String(currentFrame).padStart(4, '0');
      const safeName = (projectName || 'CelSketch').replace(/[<>:"/\\|?*\x00-\x1f]/g, '_');
      const res = await window.harmonyAPI?.exportPng(dataUrl, `${safeName}_${pad}.png`);
      if (!res) throw new Error('Não foi possível confirmar a gravação do PNG.');
      if (res.error) {
        setIsError(true);
        setStatus(`Erro: ${res.error}`);
      } else {
        setStatus(res.canceled ? canceledMessage : 'PNG exportado com sucesso!');
      }
    } else if (format === 'psd') {
      await images.preload(layers, currentFrame, currentFrame);
      const res = await exportPsdFrame(
        layers, currentFrame, canvasWidth, canvasHeight, projectName, setStatus,
        {
          bgColor: transparentBg===null ? paperColor(state) : transparentBg ? null : '#ffffff',
          postProcess,
          dpi
        }
      );
      if (res.error) {
        setIsError(true);
        setStatus(`Erro: ${res.error}`);
      } else if (res.canceled) {
        setStatus(canceledMessage);
      } else {
        const sizeLabel = res.byteLength
          ? ` (${(res.byteLength / (1024 * 1024)).toFixed(2)} MB, ${res.layerCount} camadas)`
          : '';
        const skipped = res.skippedAdjustments
          ? ` ${res.skippedAdjustments} camada(s) de ajuste ficam só na prévia composta.`
          : '';
        setStatus(`PSD exportado com sucesso!${sizeLabel}${skipped}`);
      }
    } else if (format === 'png_seq') {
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
