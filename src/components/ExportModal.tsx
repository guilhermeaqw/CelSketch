import { withPngDensity } from '../utils/pngDensity';
import {paperColor, paperOpacity} from '../utils/canvasPaper';
import { exportImages } from '../utils/layerResolver';
import React, { useState, useEffect, useMemo } from 'react';
import { X, Download } from 'lucide-react';
import './ExportModal.css';
import { useShallow } from 'zustand/react/shallow';
import { useHarmonyStore } from '../store/useHarmonyStore';
import { renderFrameToCanvas } from '../utils/canvasRenderer';
import {
  computeGifExportProfile,
  exportPngSequence,
  exportGifAnimation,
  exportVideoAnimation,
  pickSupportedVideoCodec
} from '../utils/exporter';

type ExportFormat = 'png' | 'png_seq' | 'gif' | 'mp4';
const canceledMessage = 'Exportação cancelada.';

// Keep frame counts visible without queuing a screen reader announcement per frame.
function progressPhase(message: string) {
  if (message.startsWith('Exportando PNG')) return 'Exportando sequência PNG…';
  if (message.startsWith('Codificando GIF')) return 'Codificando GIF…';
  if (message.startsWith('Renderizando Vídeo')) return 'Renderizando vídeo…';
  return message;
}

export const ExportModal: React.FC = () => {
  const {
    exportModalOpen,
    setExportModalOpen,
    projectName,
    canvasWidth,
    canvasHeight,
    fps,
    totalFrames,
    playStart,
    playEnd,
    currentFrame,
    layers,
    postProcess
  } = useHarmonyStore(
    useShallow((s) => ({
      exportModalOpen: s.exportModalOpen,
      setExportModalOpen: s.setExportModalOpen,
      projectName: s.projectName,
      canvasWidth: s.canvasWidth,
      canvasHeight: s.canvasHeight,
      fps: s.fps,
      totalFrames: s.totalFrames,
      playStart: s.playStart,
      playEnd: s.playEnd,
      currentFrame: s.currentFrame,
      layers: s.layers,
      postProcess: s.postProcess
    }))
  );

  const [format, setFormat] = useState<ExportFormat>('mp4');
  const [startFrame, setStartFrame] = useState(playStart);
  const [endFrame, setEndFrame] = useState(playEnd);
  const [startFrameStr, setStartFrameStr] = useState(String(playStart));
  const [endFrameStr, setEndFrameStr] = useState(String(playEnd));
  const [transparentBg, setTransparentBg] = useState<boolean | null>(null);
  const [gifOptimization, setGifOptimization] = useState<number>(() => {
    try {
      const saved = Number(localStorage.getItem('celsketch_gif_opt'));
      return Number.isFinite(saved) && saved >= 0 && saved <= 100 ? Math.round(saved) : 0;
    } catch {
      return 0;
    }
  });
  const [status, setStatus] = useState('');
  const [isError, setIsError] = useState(false);
  const [busy, setBusy] = useState(false);

  const videoCodec = useMemo(() => pickSupportedVideoCodec(), []);
  const gifProfile = useMemo(
    () => computeGifExportProfile(canvasWidth, canvasHeight, fps, gifOptimization),
    [canvasWidth, canvasHeight, fps, gifOptimization]
  );

  const updateGifOpt = (val: number) => {
    const clamped = Math.max(0, Math.min(100, Math.round(val)));
    setGifOptimization(clamped);
    try {
      localStorage.setItem('celsketch_gif_opt', String(clamped));
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    if (exportModalOpen) {
      setTransparentBg(null);
      setStartFrame(playStart);
      setEndFrame(playEnd);
      setStartFrameStr(String(playStart));
      setEndFrameStr(String(playEnd));
      setStatus('');
      setIsError(false);
    }
  }, [exportModalOpen, playStart, playEnd]);

  const dialog = React.useRef<HTMLDialogElement>(null);
  React.useLayoutEffect(() => {
    const element = dialog.current;
    if (!element || !exportModalOpen) return;
    element.showModal();
    return () => element.close();
  }, [exportModalOpen]);

  if (!exportModalOpen) return null;

  const safeStart = Math.max(1, Math.min(totalFrames, startFrame));
  const safeEnd = Math.max(safeStart, Math.min(totalFrames, endFrame));

  const handleExport = async () => {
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
  };

  return (
    <dialog ref={dialog} aria-labelledby="export-title" className="export-shell"
      onCancel={event => {
        event.preventDefault();
        if (!busy) setExportModalOpen(false);
      }}>
      <div className="studio-dialog export-modal"
        style={{
          width: 390,
          borderRadius: 6,
          boxShadow: '0 12px 36px rgba(0,0,0,0.65)',
          maxHeight: '95vh',
          overflow: 'auto'
        }}
      >
        <div
          style={{
            height: 36,
            background: 'var(--bg-panel-header)',
            borderBottom: '1px solid var(--studio-line)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '0 12px'
          }}
        >
          <span id="export-title" style={{ fontWeight: 600, fontSize: 12.5 }}>Exportar Animação — CelSketch</span>
          <button className="icon-btn" aria-label="Fechar exportação" disabled={busy} onClick={() => setExportModalOpen(false)}>
            <X size={14} />
          </button>
        </div>

        <div style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div>
            <div className="prop-label">Formato</div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
              {[
                { id: 'mp4', label: videoCodec.label },
                { id: 'gif', label: 'GIF Animado' },
                { id: 'png_seq', label: 'Sequência PNG' },
                { id: 'png', label: 'Frame Atual (PNG)' }
              ].map((opt) => (
                <button
                  key={opt.id}
                  aria-pressed={format === opt.id}
                  disabled={busy}
                  onClick={() => setFormat(opt.id as ExportFormat)}
                  className={`icon-btn ${format === opt.id ? 'active' : ''}`}
                  style={{ height: 30, justifyContent: 'center' }}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {format !== 'png' && (
            <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11.5 }}>
                Início:
                <input
                  type="number"
                  min={1}
                  max={totalFrames}
                  disabled={busy}
                  value={startFrameStr}
                  onChange={(e) => {
                    const raw = e.target.value;
                    setStartFrameStr(raw);
                    const n = parseInt(raw, 10);
                    if (Number.isFinite(n) && n >= 1 && n <= totalFrames) {
                      setStartFrame(n);
                    }
                  }}
                  onBlur={() => {
                    const n = Math.max(1, Math.min(totalFrames, parseInt(startFrameStr, 10) || 1));
                    setStartFrame(n);
                    setStartFrameStr(String(n));
                    if (n > endFrame) {
                      setEndFrame(n);
                      setEndFrameStr(String(n));
                    }
                  }}
                  className="harmony-input"
                  style={{ width: 56 }}
                />
              </label>
              <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11.5 }}>
                Fim:
                <input
                  type="number"
                  min={1}
                  max={totalFrames}
                  disabled={busy}
                  value={endFrameStr}
                  onChange={(e) => {
                    const raw = e.target.value;
                    setEndFrameStr(raw);
                    const n = parseInt(raw, 10);
                    if (Number.isFinite(n) && n >= 1 && n <= totalFrames) {
                      setEndFrame(n);
                    }
                  }}
                  onBlur={() => {
                    const n = Math.max(startFrame, Math.min(totalFrames, parseInt(endFrameStr, 10) || startFrame));
                    setEndFrame(n);
                    setEndFrameStr(String(n));
                  }}
                  className="harmony-input"
                  style={{ width: 56 }}
                />
              </label>
            </div>
          )}

          {(format === 'png' || format === 'png_seq') && (
            <label
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                fontSize: 11.5,
                cursor: 'pointer'
              }}
            >
              <input
                type="checkbox"
                disabled={busy}
                checked={transparentBg ?? (paperOpacity(useHarmonyStore.getState())<1)}
                onChange={(e) => setTransparentBg(e.target.checked)}
              />
              <span>Fundo Transparente (Alpha)</span>
            </label>
          )}

          {format === 'gif' && (
            <div
              style={{
                background: 'var(--bg-panel-header)',
                border: '1px solid var(--studio-line)',
                borderRadius: 6,
                padding: '9px 10px',
                display: 'flex',
                flexDirection: 'column',
                gap: 7
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <span style={{ fontSize: 12, fontWeight: 600 }}>
                  Otimização do GIF
                </span>
                <span
                  style={{
                    fontSize: 10.5,
                    fontWeight: 700,
                    padding: '1px 7px',
                    borderRadius: 99,
                    background:
                      gifOptimization <= 25
                        ? 'rgba(16, 185, 129, 0.2)'
                        : gifOptimization <= 65
                        ? 'rgba(56, 189, 248, 0.2)'
                        : 'rgba(245, 158, 11, 0.2)',
                    color: 'var(--text-main)'
                  }}
                >
                  {gifOptimization}% — {gifProfile.qualityLabel}
                </span>
              </div>

              <input
                data-gif-opt-slider="true"
                aria-label="Otimização do GIF"
                aria-valuetext={`${gifOptimization}% — ${gifProfile.qualityLabel}`}
                type="range"
                min={0}
                max={100}
                step={1}
                value={gifOptimization}
                disabled={busy}
                onChange={(e) => updateGifOpt(Number(e.target.value))}
                style={{ width: '100%', cursor: 'pointer', margin: '2px 0' }}
              />

              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: 'var(--text-muted)' }}>
                <span>0% Qualidade Máxima</span>
                <span>100% Arquivo Menor</span>
              </div>

              <div style={{ display: 'flex', gap: 4, marginTop: 1 }}>
                {[
                  { v: 0, label: '0% Original' },
                  { v: 25, label: '25% Alta' },
                  { v: 50, label: '50% Média' },
                  { v: 85, label: '85% Leve' }
                ].map((preset) => (
                  <button
                    key={preset.v}
                    aria-pressed={gifOptimization === preset.v}
                    type="button"
                    disabled={busy}
                    onClick={() => updateGifOpt(preset.v)}
                    className={`icon-btn ${gifOptimization === preset.v ? 'active' : ''}`}
                    style={{ flex: 1, height: 22, fontSize: 10, justifyContent: 'center', padding: '0 4px' }}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div data-gif-opt-specs="true" style={{ fontSize: 12, color: 'var(--text-muted)', lineHeight: 1.45 }}>
            {format === 'gif' ? (
              <>
                Resolução: <strong style={{ color: 'var(--text-main)' }}>{gifProfile.gifW}×{gifProfile.gifH}</strong> ({gifProfile.scalePercent}%) •{' '}
                {gifProfile.maxColors} cores • {gifProfile.effectiveFps} FPS •{' '}
                {gifProfile.ditherStrength > 0.5 ? 'Dithering Suave' : gifProfile.ditherStrength > 0 ? 'Dithering Leve' : 'Sem Dithering'} •{' '}
                {Math.ceil((safeEnd - safeStart + 1) / gifProfile.frameStep)} frames
              </>
            ) : (
              <>
                Resolução: {canvasWidth}×{canvasHeight} • {fps} FPS{' '}
                {format !== 'png' ? `• ${safeEnd - safeStart + 1} frames` : ''}
              </>
            )}
          </div>

          <div className="export-feedback">
            {busy && !isError && <div aria-hidden="true">{status}</div>}
            <div role="status" aria-atomic="true" className={busy ? 'export-phase' : undefined}
              data-success={!busy && !isError && status !== canceledMessage && !!status}>
              {isError ? '' : busy ? progressPhase(status) : status}
            </div>
            <div role="alert" aria-atomic="true">{isError ? status : ''}</div>
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 4 }}>
            <button
              className="icon-btn"
              onClick={() => setExportModalOpen(false)}
              disabled={busy}
              style={{ padding: '4px 12px' }}
            >
              Fechar
            </button>
            <button
              className="icon-btn active"
              onClick={handleExport}
              disabled={busy}
              style={{ padding: '4px 16px', fontWeight: 600 }}
            >
              <Download size={13} />
              <span>{busy ? 'Exportando...' : 'Exportar'}</span>
            </button>
          </div>
        </div>
      </div>
    </dialog>
  );
};
