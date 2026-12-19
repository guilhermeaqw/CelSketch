import { GifExportSettings, useGifExportSettings } from './GifExportSettings';
import { paperOpacity } from '../utils/canvasPaper';
import { canceledMessage, runModalExport, type ExportFormat } from './runModalExport';
import React, { useState, useEffect, useMemo } from 'react';
import { X, Download } from 'lucide-react';
import './ExportModal.css';
import { useShallow } from 'zustand/react/shallow';
import { useHarmonyStore } from '../store/useHarmonyStore';
import { pickSupportedVideoCodec } from '../utils/exporter';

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
  const { gifProfile, gifOptimization, updateGifOpt } = useGifExportSettings(canvasWidth, canvasHeight, fps);
  const [status, setStatus] = useState('');
  const [isError, setIsError] = useState(false);
  const [busy, setBusy] = useState(false);

  const videoCodec = useMemo(() => pickSupportedVideoCodec(), []);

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

  const handleExport = () => runModalExport({
    format, layers, currentFrame, canvasWidth, canvasHeight, postProcess, projectName,
    fps, safeStart, safeEnd, transparentBg, gifOptimization
  }, { setBusy, setIsError, setStatus });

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
                { id: 'png', label: 'Frame Atual (PNG)' },
                { id: 'psd', label: 'Frame Atual (PSD)' }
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

          {format !== 'png' && format !== 'psd' && (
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

          {(format === 'png' || format === 'png_seq' || format === 'psd') && (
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
            <GifExportSettings
              gifOptimization={gifOptimization}
              qualityLabel={gifProfile.qualityLabel}
              busy={busy}
              updateGifOpt={updateGifOpt}
            />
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
                {format !== 'png' && format !== 'psd' ? `• ${safeEnd - safeStart + 1} frames` : ''}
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
