import { useId, useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { ArrowRight, Download, Info, RefreshCw, ShieldCheck, X } from 'lucide-react';
import type { UpdateDownloadProgress } from '../types/harmony';
import './LauncherUpdateOverlay.css';

type Props = {
  phase: 'downloading' | 'ready' | 'installing';
  from: string;
  to: string;
  progress: UpdateDownloadProgress | null;
  onCancel: () => void;
};

function bytes(value: number) {
  const unit = value >= 1024 ** 3 ? 3 : value >= 1024 ** 2 ? 2 : value >= 1024 ? 1 : 0;
  return (value / 1024 ** unit).toLocaleString('pt-BR', { maximumFractionDigits: 1 })
    + ' ' + ['B', 'KiB', 'MiB', 'GiB'][unit];
}

function version(value: string) {
  return value ? 'v' + value.replace(/^v/i, '') : '—';
}

export function LauncherUpdateOverlay({ phase, from, to, progress, onCancel }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const id = useId();
  const verifying = phase === 'downloading' && progress?.stage === 'verifying';
  const downloading = phase === 'downloading' && !verifying;
  const title = phase === 'installing' ? 'Instalando atualização…'
    : phase === 'ready' ? 'Atualização pronta'
    : verifying ? 'Verificando arquivo…' : 'Baixando atualização…';
  const Icon = downloading ? Download : phase === 'installing' ? RefreshCw : ShieldCheck;
  // The updater reports zero when the server omits the content length.
  const percent = !downloading ? 100
    : progress && (progress.totalBytes > 0 || progress.percent > 0) && Number.isFinite(progress.percent)
      ? Math.min(100, Math.max(0, Math.floor(progress.percent))) : undefined;

  useLayoutEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);

  return createPortal(
    <dialog ref={dialog} className="cs-update" aria-labelledby={id} aria-describedby={id + '-restart'}
      onCancel={event => {
        event.preventDefault();
        if (downloading) onCancel();
      }}>
      <header>
        <span className="cs-update-icon"><Icon size={20} aria-hidden="true" /></span>
        <div>
          <h2 id={id} aria-live="polite">{title}</h2>
          <div className="cs-update-versions">
            CelSketch {version(from)} <ArrowRight size={14} aria-label="para" /> <strong>{version(to)}</strong>
          </div>
        </div>
      </header>
      <div className="cs-update-row">
        <span>{downloading ? 'Download' : 'Download concluído'}</span>
        <strong>{percent === undefined ? '—' : percent + '%'}</strong>
      </div>
      <progress aria-label="Download da atualização" max={100} value={percent} />
      {downloading && progress && (
        <div className="cs-update-row cs-update-details">
          <span>{bytes(progress.downloadedBytes)}{progress.totalBytes > 0 && ' de ' + bytes(progress.totalBytes)}</span>
          {progress.speedBytesPerSec > 0 && <span>{bytes(progress.speedBytesPerSec)}/s</span>}
        </div>
      )}
      <p id={id + '-restart'}>O CelSketch será reiniciado automaticamente após a instalação.</p>
      {downloading && <button type="button" onClick={onCancel}>Cancelar download</button>}
    </dialog>,
    document.body
  );
}

export function UpdateNotice({ message, onClose }: { message: string; onClose: () => void }) {
  return createPortal(
    <div className="cs-update-notice">
      <Info size={16} aria-hidden="true" />
      <span role="status">{message}</span>
      <button type="button" aria-label="Fechar aviso" onClick={onClose}><X size={15} aria-hidden="true" /></button>
    </div>,
    document.body
  );
}
