import { Lock, Unlock, Pin } from 'lucide-react';
import { useHarmonyStore } from '../../store/useHarmonyStore';
import type { DrawingLayer } from '../../types/harmony';
import { stopTimelineActivation } from './timelineKeyboard';

interface DrawingControlsProps {
  layer: DrawingLayer;
  compact: boolean;
  clipBaseLayer?: DrawingLayer;
  isClipped: boolean;
}

export function TimelineDrawingControls({ layer, compact, clipBaseLayer, isClipped }: DrawingControlsProps) {
  const {
    toggleLayerLock, toggleLayerClippingMask, toggleLayerSolo, toggleLayerAlphaLock, toggleLayerHold
  } = useHarmonyStore.getState();
  const clipBaseName = clipBaseLayer?.name || 'Sem base';
  const clipAction = isClipped
    ? 'Desativar recorte de ' + layer.name + ' · ' + (clipBaseLayer ? 'Base: ' + clipBaseName : 'Sem base')
    : 'Ativar recorte de ' + layer.name + ' na camada abaixo';

  return (
    <>
      <button
        type="button"
        className="timeline-clip"
        data-clipping-badge={isClipped || undefined}
        data-orphan={isClipped && !clipBaseLayer}
        aria-label={clipAction}
        title={clipAction}
        onKeyDown={stopTimelineActivation}
        onClick={e => {
          e.stopPropagation();
          toggleLayerClippingMask(layer.id);
        }}
      >
        <span aria-hidden="true">{isClipped && !clipBaseLayer ? '!' : '↳'}</span>
        {isClipped && !compact && <span className="timeline-clip-base">{clipBaseName}</span>}
      </button>
      <button
        className="track-toggle"
        aria-pressed={Boolean(layer.solo)}
        onClick={(e) => {
          e.stopPropagation();
          toggleLayerSolo(layer.id);
        }}
        style={{
          background: layer.solo ? '#eab308' : 'transparent',
          border: `1px solid ${layer.solo ? '#facc15' : 'var(--studio-line)'}`,
          borderRadius: 2,
          color: layer.solo ? '#111' : 'var(--text-muted)',
          fontSize: 9,
          fontWeight: 800,
          width: 15,
          height: 15,
          cursor: 'pointer',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center'
        }}
        title="Solo (Isolar esta layer)"
      >
        S
      </button>
      {!compact && (
        <>
          <button
            aria-pressed={Boolean(layer.locked)}
            onClick={(e) => {
              e.stopPropagation();
              toggleLayerLock(layer.id);
            }}
            style={{ background: 'none', border: 'none', color: layer.locked ? '#f59e0b' : 'var(--text-muted)', cursor: 'pointer' }}
            title="Bloquear Layer"
          >
            {layer.locked ? <Lock size={11} /> : <Unlock size={11} />}
          </button>
          <button
            aria-pressed={Boolean(layer.alphaLock)}
            onClick={(e) => {
              e.stopPropagation();
              toggleLayerAlphaLock(layer.id);
            }}
            style={{
              background: layer.alphaLock ? 'rgba(56, 189, 248, 0.22)' : 'transparent',
              border: `1px solid ${layer.alphaLock ? '#38bdf8' : 'var(--studio-line)'}`,
              borderRadius: 2,
              width: 15,
              height: 15,
              padding: 0,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0
            }}
            title={layer.alphaLock ? 'Bloquear Pixels Transparentes: ATIVO' : 'Bloquear Pixels Transparentes (Alpha Lock)'}
          >
            <svg width="9" height="9" viewBox="0 0 8 8">
              <rect x="0" y="0" width="4" height="4" fill={layer.alphaLock ? '#38bdf8' : 'var(--text-muted)'} />
              <rect x="4" y="4" width="4" height="4" fill={layer.alphaLock ? '#38bdf8' : 'var(--text-muted)'} />
              <rect x="4" y="0" width="4" height="4" fill={layer.alphaLock ? '#0f172a' : '#333'} />
              <rect x="0" y="4" width="4" height="4" fill={layer.alphaLock ? '#0f172a' : '#333'} />
            </svg>
          </button>
        </>
      )}
      <button
        className="track-toggle"
        aria-pressed={Boolean(layer.holdFrames)}
        onClick={(e) => {
          e.stopPropagation();
          toggleLayerHold(layer.id);
        }}
        style={{
          background: 'none',
          border: 'none',
          color: layer.holdFrames ? 'var(--signal)' : 'var(--text-muted)',
          cursor: 'pointer'
        }}
        title={layer.holdFrames ? 'Hold Exposure ON' : 'Hold Exposure OFF'}
      >
        <Pin size={11} />
      </button>
    </>
  );
}
