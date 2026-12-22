import { useEffect, useState } from 'react';

export interface CropDialogProps {
  cropMode: boolean;
  cropRect: { left: number; top: number; right: number; bottom: number };
  onChangeCropRect: (updater: (r: { left: number; top: number; right: number; bottom: number }) => { left: number; top: number; right: number; bottom: number }) => void;
  onApplyCrop: () => void;
  onCancelCrop: () => void;
  onResetCrop: () => void;
}

export function StageCropDialog({
  cropMode,
  cropRect,
  onChangeCropRect,
  onApplyCrop,
  onCancelCrop,
  onResetCrop
}: CropDialogProps) {
  const [cropWStr, setCropWStr] = useState(String(Math.round(cropRect.right - cropRect.left)));
  const [cropHStr, setCropHStr] = useState(String(Math.round(cropRect.bottom - cropRect.top)));
  useEffect(() => {
    setCropWStr(String(Math.round(cropRect.right - cropRect.left)));
    setCropHStr(String(Math.round(cropRect.bottom - cropRect.top)));
  }, [cropRect.left, cropRect.right, cropRect.top, cropRect.bottom]);

  if (!cropMode) return null;
  return (
    <div
      style={{
        position: 'absolute',
        left: 16,
        top: 16,
        width: 'min(280px, 100% - 32px)', color: 'var(--text-main)',
        background: 'var(--bg-panel)',
        border: '1px solid var(--studio-line)',
        borderRadius: 9,
        boxShadow: '0 8px 24px rgba(0,0,0,0.65)',
        zIndex: 50,
        overflow: 'hidden'
      }}
    >
      <div
        style={{
          height: 28,
          background: 'var(--bg-panel-header)',
          borderBottom: '1px solid var(--studio-line)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '0 10px',
          fontSize: 11.5,
          fontWeight: 600,
          color: 'var(--text-main)'
        }}
      >
        <span>Alterar tamanho da tela</span>
        <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>C</span>
      </div>
      <div style={{ padding: 10, display: 'flex', gap: 10 }}>
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 8 }}>
          <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 11 }}>
            <span>Largura (px)</span>
            <input
              type="number"
              min={64}
              max={10240}
              value={cropWStr}
              onChange={(e) => {
                const raw = e.target.value;
                setCropWStr(raw);
                const n = Math.round(Number(raw));
                if (Number.isFinite(n) && n >= 64 && n <= 10240) {
                  onChangeCropRect((r) => ({ ...r, right: r.left + n }));
                }
              }}
              onBlur={() => {
                const n = Math.max(64, Math.min(10240, Math.round(Number(cropWStr) || 64)));
                setCropWStr(String(n));
                onChangeCropRect((r) => ({ ...r, right: r.left + n }));
              }}
              className="harmony-input"
              style={{ width: 72 }}
            />
          </label>
          <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 11 }}>
            <span>Altura (px)</span>
            <input
              type="number"
              min={64}
              max={10240}
              value={cropHStr}
              onChange={(e) => {
                const raw = e.target.value;
                setCropHStr(raw);
                const n = Math.round(Number(raw));
                if (Number.isFinite(n) && n >= 64 && n <= 10240) {
                  onChangeCropRect((r) => ({ ...r, bottom: r.top + n }));
                }
              }}
              onBlur={() => {
                const n = Math.max(64, Math.min(10240, Math.round(Number(cropHStr) || 64)));
                setCropHStr(String(n));
                onChangeCropRect((r) => ({ ...r, bottom: r.top + n }));
              }}
              className="harmony-input"
              style={{ width: 72 }}
            />
          </label>
          <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>Arraste as alças</div>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 5, width: 72 }}>
          <button
            className="icon-btn active"
            onClick={onApplyCrop}
            style={{ width: '100%', justifyContent: 'center', fontWeight: 600 }}
          >
            OK
          </button>
          <button
            className="icon-btn"
            onClick={onCancelCrop}
            style={{ width: '100%', justifyContent: 'center', background: 'var(--bg-panel-header)' }}
          >
            Cancelar
          </button>
          <button
            className="icon-btn"
            onClick={onResetCrop}
            style={{ width: '100%', justifyContent: 'center', background: 'var(--bg-panel-header)' }}
          >
            Redefinir
          </button>
        </div>
      </div>
    </div>
  );
}
