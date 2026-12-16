import { useMemo, useState } from 'react';
import { computeGifExportProfile } from '../utils/exporter';

export function useGifExportSettings(canvasWidth: number, canvasHeight: number, fps: number) {
  const [gifOptimization, setGifOptimization] = useState<number>(() => {
    try {
      const saved = Number(localStorage.getItem('celsketch_gif_opt'));
      return Number.isFinite(saved) && saved >= 0 && saved <= 100 ? Math.round(saved) : 0;
    } catch {
      return 0;
    }
  });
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
      // Keep the preference in memory when storage is unavailable.
    }
  };

  return { gifProfile, gifOptimization, updateGifOpt };
}

interface Props {
  gifOptimization: number;
  qualityLabel: string;
  busy: boolean;
  updateGifOpt: (value: number) => void;
}

export function GifExportSettings({ gifOptimization, qualityLabel, busy, updateGifOpt }: Props) {
  return (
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
          {gifOptimization}% — {qualityLabel}
        </span>
      </div>

      <input
        data-gif-opt-slider="true"
        aria-label="Otimização do GIF"
        aria-valuetext={`${gifOptimization}% — ${qualityLabel}`}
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
  );
}
