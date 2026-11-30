import React, { useEffect, useMemo, useState } from 'react';
import { ArrowLeftRight, Film, Palette, Smartphone, X } from 'lucide-react';
import { useHarmonyStore } from '../store/useHarmonyStore';

type PresetCategory = 'animation' | 'social' | 'illustration';

interface CanvasPreset {
  id: string;
  label: string;
  w: number;
  h: number;
  fps: number;
  frames: number;
  ratio: string;
}

const PRESETS_BY_CATEGORY: Record<PresetCategory, CanvasPreset[]> = {
  animation: [
    { id: 'fhd-24', label: 'Full HD', w: 1920, h: 1080, fps: 24, frames: 60, ratio: '16:9' },
    { id: 'hd-24', label: 'HD 720p', w: 1280, h: 720, fps: 24, frames: 60, ratio: '16:9' },
    { id: 'uhd-24', label: '4K UHD', w: 3840, h: 2160, fps: 24, frames: 60, ratio: '16:9' },
    { id: 'cinema', label: 'Cinema', w: 2560, h: 1080, fps: 24, frames: 72, ratio: '21:9' },
    { id: 'tv-43', label: 'Clássico 4:3', w: 1440, h: 1080, fps: 24, frames: 60, ratio: '4:3' },
    { id: 'sakuga-12', label: 'On Twos', w: 1920, h: 1080, fps: 12, frames: 48, ratio: '16:9' }
  ],
  social: [
    { id: 'reels', label: 'Reels / Shorts', w: 1080, h: 1920, fps: 24, frames: 72, ratio: '9:16' },
    { id: 'tiktok-60', label: 'Vertical 60fps', w: 1080, h: 1920, fps: 60, frames: 120, ratio: '9:16' },
    { id: 'square', label: 'Quadrado', w: 1080, h: 1080, fps: 24, frames: 48, ratio: '1:1' },
    { id: 'portrait-45', label: 'Feed 4:5', w: 1080, h: 1350, fps: 24, frames: 48, ratio: '4:5' },
    { id: 'yt-30', label: 'YouTube 30fps', w: 1920, h: 1080, fps: 30, frames: 90, ratio: '16:9' },
    { id: 'gif-sticker', label: 'GIF / Sticker', w: 512, h: 512, fps: 12, frames: 24, ratio: '1:1' }
  ],
  illustration: [
    { id: 'qhd', label: 'Tela 2K', w: 2560, h: 1440, fps: 24, frames: 24, ratio: '16:9' },
    { id: 'a4-p', label: 'A4 Retrato', w: 2480, h: 3508, fps: 24, frames: 24, ratio: '5:7' },
    { id: 'a4-l', label: 'A4 Paisagem', w: 3508, h: 2480, fps: 24, frames: 24, ratio: '7:5' },
    { id: 'sq-2k', label: 'Quadrado 2K', w: 2048, h: 2048, fps: 24, frames: 24, ratio: '1:1' },
    { id: 'manga', label: 'Página HQ', w: 2000, h: 2800, fps: 24, frames: 24, ratio: '5:7' },
    { id: 'banner', label: 'Banner', w: 2560, h: 1080, fps: 24, frames: 24, ratio: '21:9' }
  ]
};

const FPS_CHIPS = [12, 24, 30, 60];
const FRAME_CHIPS = [24, 48, 60, 120, 240];

function gcd(a: number, b: number): number {
  let x = Math.abs(Math.round(a)) || 1;
  let y = Math.abs(Math.round(b)) || 1;
  while (y !== 0) {
    const t = y;
    y = x % y;
    x = t;
  }
  return x || 1;
}

function formatAspectRatio(w: number, h: number): string {
  if (!w || !h) return '—';
  const r = w / h;
  if (Math.abs(r - 16 / 9) < 0.02) return '16:9';
  if (Math.abs(r - 9 / 16) < 0.02) return '9:16';
  if (Math.abs(r - 21 / 9) < 0.04) return '21:9';
  if (Math.abs(r - 4 / 3) < 0.02) return '4:3';
  if (Math.abs(r - 3 / 4) < 0.02) return '3:4';
  if (Math.abs(r - 4 / 5) < 0.02) return '4:5';
  if (Math.abs(r - 1) < 0.01) return '1:1';
  const d = gcd(w, h);
  const rw = Math.round(w / d);
  const rh = Math.round(h / d);
  if (rw <= 32 && rh <= 32) return `${rw}:${rh}`;
  return `${r.toFixed(2)}:1`;
}

function suggestSceneName(existingNames: string[]): string {
  const used = new Set(existingNames.map((n) => n.trim().toLowerCase()));
  for (let i = 1; i <= 999; i++) {
    const candidate = `Cena_${String(i).padStart(2, '0')}`;
    if (!used.has(candidate.toLowerCase())) return candidate;
  }
  return `Cena_${existingNames.length + 1}`;
}

export const NewProjectModal: React.FC = () => {
  const isOpen = useHarmonyStore((s) => s.newProjectModalOpen);
  const setNewProjectModalOpen = useHarmonyStore((s) => s.setNewProjectModalOpen);
  const createNewScene = useHarmonyStore((s) => s.createNewScene);
  const openScenes = useHarmonyStore((s) => s.openScenes);

  const [category, setCategory] = useState<PresetCategory>('animation');
  const [sceneName, setSceneName] = useState('Cena_01');
  const [widthStr, setWidthStr] = useState('1920');
  const [heightStr, setHeightStr] = useState('1080');
  const [fpsStr, setFpsStr] = useState('24');
  const [framesStr, setFramesStr] = useState('60');

  useEffect(() => {
    if (!isOpen) return;
    setSceneName(suggestSceneName(openScenes.map((sc) => sc.name)));
  }, [isOpen, openScenes]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setNewProjectModalOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [isOpen, setNewProjectModalOpen]);

  const parsedWidth = useMemo(() => {
    const n = Math.round(Number(widthStr));
    return Number.isFinite(n) && n > 0 ? Math.max(64, Math.min(8192, n)) : 1920;
  }, [widthStr]);

  const parsedHeight = useMemo(() => {
    const n = Math.round(Number(heightStr));
    return Number.isFinite(n) && n > 0 ? Math.max(64, Math.min(8192, n)) : 1080;
  }, [heightStr]);

  const parsedFps = useMemo(() => {
    const n = Math.round(Number(fpsStr));
    return Number.isFinite(n) && n > 0 ? Math.max(1, Math.min(120, n)) : 24;
  }, [fpsStr]);

  const parsedFrames = useMemo(() => {
    const n = Math.round(Number(framesStr));
    return Number.isFinite(n) && n > 0 ? Math.max(1, Math.min(1000, n)) : 60;
  }, [framesStr]);

  if (!isOpen) return null;

  const durationSec = (parsedFrames / parsedFps).toFixed(1).replace('.', ',');
  const aspectLabel = formatAspectRatio(parsedWidth, parsedHeight);

  // Proportional frame box inside 240x110 preview container
  const maxBoxW = 196;
  const maxBoxH = 92;
  const aspect = parsedWidth / parsedHeight;
  let previewW = maxBoxW;
  let previewH = maxBoxW / aspect;
  if (previewH > maxBoxH) {
    previewH = maxBoxH;
    previewW = maxBoxH * aspect;
  }
  previewW = Math.max(24, Math.round(previewW));
  previewH = Math.max(24, Math.round(previewH));

  const presets = PRESETS_BY_CATEGORY[category];

  const handleApplyPreset = (p: CanvasPreset) => {
    setWidthStr(String(p.w));
    setHeightStr(String(p.h));
    setFpsStr(String(p.fps));
    setFramesStr(String(p.frames));
  };

  const handleSwapOrientation = () => {
    setWidthStr(String(parsedHeight));
    setHeightStr(String(parsedWidth));
  };

  const handleSubmit = (e?: React.FormEvent) => {
    e?.preventDefault();
    createNewScene(sceneName.trim() || suggestSceneName(openScenes.map((sc) => sc.name)), parsedWidth, parsedHeight, parsedFps, parsedFrames);
    setNewProjectModalOpen(false);
  };

  const rawW = Number(widthStr);
  const rawH = Number(heightStr);
  const dimWarning =
    (widthStr !== '' && (rawW < 64 || rawW > 8192)) || (heightStr !== '' && (rawH < 64 || rawH > 8192));

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Novo Projeto"
      data-new-project-modal="true"
      onClick={() => setNewProjectModalOpen(false)}
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(5, 9, 18, 0.72)',
        backdropFilter: 'blur(6px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 2200
      }}
    >
      <form
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        style={{
          width: 716,
          maxWidth: '94vw',
          background: 'linear-gradient(155deg, #1b2232 0%, #151a26 55%, #121620 100%)',
          border: '1px solid rgba(148, 163, 184, 0.2)',
          borderRadius: 14,
          overflow: 'hidden',
          boxShadow: '0 24px 64px rgba(0, 0, 0, 0.72)',
          color: '#e2e8f0',
          display: 'flex',
          flexDirection: 'column'
        }}
      >
        {/* Header */}
        <div
          style={{
            height: 46,
            padding: '0 16px 0 20px',
            background: 'rgba(10, 14, 24, 0.55)',
            borderBottom: '1px solid rgba(148, 163, 184, 0.12)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between'
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <img src="./icon.png" alt="CelSketch" style={{ width: 20, height: 20, borderRadius: 5 }} />
            <span style={{ fontSize: 14, fontWeight: 700, color: '#f8fafc', letterSpacing: '-0.1px' }}>
              Novo Projeto
            </span>
          </div>
          <button
            type="button"
            className="icon-btn"
            onClick={() => setNewProjectModalOpen(false)}
            title="Fechar (Esc)"
            style={{ width: 28, height: 28, borderRadius: 7 }}
          >
            <X size={15} />
          </button>
        </div>

        {/* 2-Column Body */}
        <div style={{ display: 'grid', gridTemplateColumns: '326px 1fr', minHeight: 378 }}>
          {/* Left Column: Preset Categories & Cards */}
          <div
            style={{
              padding: '16px 16px 16px 20px',
              borderRight: '1px solid rgba(148, 163, 184, 0.1)',
              background: 'rgba(11, 16, 28, 0.35)',
              display: 'flex',
              flexDirection: 'column',
              gap: 12
            }}
          >
            {/* Category Tabs */}
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(3, 1fr)',
                gap: 4,
                padding: 3,
                borderRadius: 9,
                background: 'rgba(15, 23, 42, 0.72)',
                border: '1px solid rgba(148, 163, 184, 0.12)'
              }}
            >
              {[
                { id: 'animation' as const, label: 'Animação', Icon: Film },
                { id: 'social' as const, label: 'Redes', Icon: Smartphone },
                { id: 'illustration' as const, label: 'Ilustração', Icon: Palette }
              ].map(({ id, label, Icon }) => {
                const active = category === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setCategory(id)}
                    style={{
                      height: 29,
                      borderRadius: 7,
                      border: 'none',
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: 5,
                      fontSize: 11.5,
                      fontWeight: active ? 700 : 500,
                      background: active ? 'linear-gradient(135deg, #2563eb, #3b82f6)' : 'transparent',
                      color: active ? '#ffffff' : '#94a3b8',
                      transition: 'background 0.14s, color 0.14s'
                    }}
                  >
                    <Icon size={12.5} />
                    <span>{label}</span>
                  </button>
                );
              })}
            </div>

            {/* Preset Grid */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, flex: 1 }}>
              {presets.map((p) => {
                const isSelected = parsedWidth === p.w && parsedHeight === p.h && parsedFps === p.fps;
                const isDimMatch = parsedWidth === p.w && parsedHeight === p.h;
                const miniAspect = p.w / p.h;
                let mw = 28;
                let mh = 28 / miniAspect;
                if (mh > 22) {
                  mh = 22;
                  mw = 22 * miniAspect;
                }
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => handleApplyPreset(p)}
                    style={{
                      borderRadius: 10,
                      padding: '10px 11px',
                      cursor: 'pointer',
                      textAlign: 'left',
                      display: 'flex',
                      flexDirection: 'column',
                      justifyContent: 'space-between',
                      gap: 8,
                      background: isSelected
                        ? 'linear-gradient(145deg, rgba(37, 99, 235, 0.28), rgba(59, 130, 246, 0.14))'
                        : isDimMatch
                        ? 'rgba(59, 130, 246, 0.12)'
                        : 'rgba(24, 32, 48, 0.65)',
                      border: isSelected
                        ? '1px solid rgba(96, 165, 250, 0.72)'
                        : isDimMatch
                        ? '1px solid rgba(96, 165, 250, 0.35)'
                        : '1px solid rgba(148, 163, 184, 0.12)',
                      boxShadow: isSelected ? '0 4px 16px rgba(37, 99, 235, 0.22)' : 'none',
                      transition: 'border-color 0.12s, background 0.12s'
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%' }}>
                      <div
                        style={{
                          width: 32,
                          height: 24,
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'flex-start'
                        }}
                      >
                        <div
                          style={{
                            width: Math.max(10, Math.round(mw)),
                            height: Math.max(10, Math.round(mh)),
                            borderRadius: 2.5,
                            border: `1.5px solid ${isSelected ? '#93c5fd' : '#64748b'}`,
                            background: isSelected ? 'rgba(96, 165, 250, 0.2)' : 'rgba(148, 163, 184, 0.08)'
                          }}
                        />
                      </div>
                      <span
                        style={{
                          fontSize: 9.5,
                          fontWeight: 700,
                          padding: '1px 5px',
                          borderRadius: 4,
                          background: isSelected ? 'rgba(59, 130, 246, 0.35)' : 'rgba(148, 163, 184, 0.12)',
                          color: isSelected ? '#bfdbfe' : '#94a3b8'
                        }}
                      >
                        {p.ratio}
                      </span>
                    </div>
                    <div>
                      <div style={{ fontSize: 12, fontWeight: 700, color: '#f8fafc', lineHeight: 1.2 }}>
                        {p.label}
                      </div>
                      <div style={{ fontSize: 10.5, color: '#8ea0bc', marginTop: 2 }}>
                        {p.w}×{p.h} • {p.fps}fps
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Right Column: Live Proportional Preview + Exact Parameters */}
          <div style={{ padding: '16px 20px', display: 'flex', flexDirection: 'column', gap: 13 }}>
            {/* Live Aspect Preview Stage */}
            <div
              style={{
                height: 122,
                borderRadius: 11,
                border: '1px solid rgba(148, 163, 184, 0.14)',
                background:
                  'radial-gradient(circle at 50% 45%, rgba(37, 99, 235, 0.16) 0%, rgba(11, 16, 28, 0.92) 72%)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                position: 'relative',
                overflow: 'hidden'
              }}
            >
              <div
                style={{
                  width: previewW,
                  height: previewH,
                  borderRadius: 4,
                  background: '#f8fafc',
                  border: '1px solid rgba(147, 197, 253, 0.9)',
                  boxShadow: '0 8px 24px rgba(0, 0, 0, 0.55)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  position: 'relative',
                  transition: 'width 0.16s ease, height 0.16s ease'
                }}
              >
                {/* Safe-frame inner guide */}
                <div
                  style={{
                    position: 'absolute',
                    inset: '11%',
                    border: '1px dashed rgba(59, 130, 246, 0.35)',
                    borderRadius: 2,
                    pointerEvents: 'none'
                  }}
                />
                {previewW >= 62 && previewH >= 34 && (
                  <span style={{ fontSize: 10, fontWeight: 700, color: '#334155', letterSpacing: '-0.2px' }}>
                    {aspectLabel}
                  </span>
                )}
              </div>

              <span
                style={{
                  position: 'absolute',
                  left: 10,
                  bottom: 8,
                  fontSize: 10.5,
                  fontWeight: 600,
                  color: '#93c5fd',
                  background: 'rgba(15, 23, 42, 0.72)',
                  padding: '2px 7px',
                  borderRadius: 5
                }}
              >
                {parsedWidth} × {parsedHeight} px
              </span>
              <span
                style={{
                  position: 'absolute',
                  right: 10,
                  bottom: 8,
                  fontSize: 10.5,
                  fontWeight: 600,
                  color: '#cbd5e1',
                  background: 'rgba(15, 23, 42, 0.72)',
                  padding: '2px 7px',
                  borderRadius: 5
                }}
              >
                {durationSec}s
              </span>
            </div>

            {/* Scene Name */}
            <label style={{ display: 'flex', flexDirection: 'column', gap: 5, fontSize: 11, fontWeight: 600, color: '#94a3b8' }}>
              <span>Nome da Cena</span>
              <input
                autoFocus
                data-new-project-name="true"
                className="harmony-input"
                value={sceneName}
                onChange={(e) => setSceneName(e.target.value)}
                placeholder="Cena_01"
                style={{
                  height: 34,
                  padding: '0 10px',
                  borderRadius: 8,
                  background: 'rgba(10, 14, 24, 0.65)',
                  border: '1px solid rgba(148, 163, 184, 0.2)',
                  fontSize: 12.5,
                  color: '#f8fafc'
                }}
              />
            </label>

            {/* Dimensions + Orientation Swap */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: 11, fontWeight: 600, color: '#94a3b8' }}>Dimensões (px)</span>
                {dimWarning && (
                  <span style={{ fontSize: 10, color: '#fbbf24' }}>64 – 8192 px</span>
                )}
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 34px 1fr', gap: 8, alignItems: 'center' }}>
                <div style={{ position: 'relative' }}>
                  <span
                    style={{
                      position: 'absolute',
                      left: 10,
                      top: '50%',
                      transform: 'translateY(-50%)',
                      fontSize: 10.5,
                      fontWeight: 700,
                      color: '#64748b',
                      pointerEvents: 'none'
                    }}
                  >
                    L
                  </span>
                  <input
                    type="number"
                    min={64}
                    max={8192}
                    data-new-project-width="true"
                    className="harmony-input"
                    value={widthStr}
                    onChange={(e) => setWidthStr(e.target.value)}
                    onBlur={() => setWidthStr(String(parsedWidth))}
                    style={{
                      width: '100%',
                      height: 34,
                      paddingLeft: 26,
                      paddingRight: 8,
                      borderRadius: 8,
                      background: 'rgba(10, 14, 24, 0.65)',
                      border: '1px solid rgba(148, 163, 184, 0.2)',
                      fontSize: 12.5,
                      color: '#f8fafc'
                    }}
                  />
                </div>
                <button
                  type="button"
                  onClick={handleSwapOrientation}
                  title="Inverter orientação (Largura ↔ Altura)"
                  style={{
                    width: 34,
                    height: 34,
                    borderRadius: 8,
                    border: '1px solid rgba(148, 163, 184, 0.18)',
                    background: 'rgba(30, 41, 59, 0.65)',
                    color: '#93c5fd',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center'
                  }}
                >
                  <ArrowLeftRight size={14} />
                </button>
                <div style={{ position: 'relative' }}>
                  <span
                    style={{
                      position: 'absolute',
                      left: 10,
                      top: '50%',
                      transform: 'translateY(-50%)',
                      fontSize: 10.5,
                      fontWeight: 700,
                      color: '#64748b',
                      pointerEvents: 'none'
                    }}
                  >
                    A
                  </span>
                  <input
                    type="number"
                    min={64}
                    max={8192}
                    data-new-project-height="true"
                    className="harmony-input"
                    value={heightStr}
                    onChange={(e) => setHeightStr(e.target.value)}
                    onBlur={() => setHeightStr(String(parsedHeight))}
                    style={{
                      width: '100%',
                      height: 34,
                      paddingLeft: 26,
                      paddingRight: 8,
                      borderRadius: 8,
                      background: 'rgba(10, 14, 24, 0.65)',
                      border: '1px solid rgba(148, 163, 184, 0.2)',
                      fontSize: 12.5,
                      color: '#f8fafc'
                    }}
                  />
                </div>
              </div>
            </div>

            {/* FPS Quick Chips + Custom */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
              <span style={{ fontSize: 11, fontWeight: 600, color: '#94a3b8' }}>Taxa de Quadros (FPS)</span>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                {FPS_CHIPS.map((v) => {
                  const active = parsedFps === v;
                  return (
                    <button
                      key={v}
                      type="button"
                      onClick={() => setFpsStr(String(v))}
                      style={{
                        flex: 1,
                        height: 30,
                        borderRadius: 7,
                        border: active ? '1px solid rgba(96, 165, 250, 0.7)' : '1px solid rgba(148, 163, 184, 0.16)',
                        background: active ? 'rgba(37, 99, 235, 0.34)' : 'rgba(15, 23, 42, 0.65)',
                        color: active ? '#ffffff' : '#94a3b8',
                        fontSize: 11.5,
                        fontWeight: active ? 700 : 500,
                        cursor: 'pointer'
                      }}
                    >
                      {v}
                    </button>
                  );
                })}
                <input
                  type="number"
                  min={1}
                  max={120}
                  data-new-project-fps="true"
                  className="harmony-input"
                  value={fpsStr}
                  onChange={(e) => setFpsStr(e.target.value)}
                  onBlur={() => setFpsStr(String(parsedFps))}
                  title="FPS personalizado (1–120)"
                  style={{
                    width: 64,
                    height: 30,
                    borderRadius: 7,
                    background: 'rgba(10, 14, 24, 0.65)',
                    border: '1px solid rgba(148, 163, 184, 0.2)',
                    fontSize: 12,
                    color: '#f8fafc',
                    textAlign: 'center'
                  }}
                />
              </div>
            </div>

            {/* Duration / Total Frames */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
              <span style={{ fontSize: 11, fontWeight: 600, color: '#94a3b8' }}>Duração (Frames)</span>
              <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                {FRAME_CHIPS.map((v) => {
                  const active = parsedFrames === v;
                  return (
                    <button
                      key={v}
                      type="button"
                      onClick={() => setFramesStr(String(v))}
                      style={{
                        flex: 1,
                        height: 30,
                        borderRadius: 7,
                        border: active ? '1px solid rgba(96, 165, 250, 0.7)' : '1px solid rgba(148, 163, 184, 0.16)',
                        background: active ? 'rgba(37, 99, 235, 0.34)' : 'rgba(15, 23, 42, 0.65)',
                        color: active ? '#ffffff' : '#94a3b8',
                        fontSize: 11,
                        fontWeight: active ? 700 : 500,
                        cursor: 'pointer'
                      }}
                    >
                      {v}
                    </button>
                  );
                })}
                <input
                  type="number"
                  min={1}
                  max={1000}
                  data-new-project-frames="true"
                  className="harmony-input"
                  value={framesStr}
                  onChange={(e) => setFramesStr(e.target.value)}
                  onBlur={() => setFramesStr(String(parsedFrames))}
                  title="Total de frames (1–1000)"
                  style={{
                    width: 64,
                    height: 30,
                    borderRadius: 7,
                    background: 'rgba(10, 14, 24, 0.65)',
                    border: '1px solid rgba(148, 163, 184, 0.2)',
                    fontSize: 12,
                    color: '#f8fafc',
                    textAlign: 'center'
                  }}
                />
              </div>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div
          style={{
            padding: '12px 20px',
            background: 'rgba(10, 14, 24, 0.6)',
            borderTop: '1px solid rgba(148, 163, 184, 0.12)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12
          }}
        >
          <span style={{ fontSize: 11, color: '#8ea0bc' }}>
            {parsedWidth}×{parsedHeight} • {parsedFps} FPS • {parsedFrames} frames ({durationSec}s)
          </span>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <button
              type="button"
              onClick={() => setNewProjectModalOpen(false)}
              style={{
                height: 34,
                padding: '0 16px',
                borderRadius: 8,
                border: '1px solid rgba(148, 163, 184, 0.2)',
                background: 'rgba(30, 41, 59, 0.5)',
                color: '#cbd5e1',
                fontSize: 12,
                fontWeight: 600,
                cursor: 'pointer'
              }}
            >
              Cancelar
            </button>
            <button
              type="submit"
              data-new-project-create="true"
              style={{
                height: 34,
                padding: '0 22px',
                borderRadius: 8,
                border: 'none',
                background: 'linear-gradient(135deg, #2563eb 0%, #3b82f6 100%)',
                color: '#ffffff',
                fontSize: 12.5,
                fontWeight: 700,
                cursor: 'pointer',
                boxShadow: '0 6px 18px rgba(37, 99, 235, 0.36)'
              }}
            >
              Criar Cena
            </button>
          </div>
        </div>
      </form>
    </div>
  );
};

export default NewProjectModal;
