import React, { useRef, useEffect, useState } from 'react';

import { Triangle, Square, Orbit } from 'lucide-react';
import { preference, remember } from '../store/illustration';
import { drawField, marker, pickSV, type FieldMode } from './colorWheelField';

const modeKey = 'colorWheel.mode';
const modes = [
  ['triangle', 'Triângulo', Triangle],
  ['square', 'Quadrado', Square],
  ['sphere', 'Esfera 3D', Orbit],
] as const;

interface ColorWheelProps {
  hex: string;
  onChange: (hex: string) => void;
  onCommit?: (hex: string) => void;
}

function normalizeHex(raw: string): string {
  const clean = raw.trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{3}$/.test(clean)) {
    return `#${clean[0]}${clean[0]}${clean[1]}${clean[1]}${clean[2]}${clean[2]}`;
  }
  if (/^[0-9a-fA-F]{6}$/.test(clean)) {
    return `#${clean}`;
  }
  return '#141414';
}

function hexToHsv(hex: string, fallbackHue = 0): { h: number; s: number; v: number } {
  const norm = normalizeHex(hex).slice(1);
  const r = parseInt(norm.substring(0, 2), 16) / 255;
  const g = parseInt(norm.substring(2, 4), 16) / 255;
  const b = parseInt(norm.substring(4, 6), 16) / 255;

  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;

  // Preserve current hue when picking black, white, or gray (d === 0)!
  let h = fallbackHue;
  if (d > 0.0001) {
    if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) * 60;
    else if (max === g) h = ((b - r) / d + 2) * 60;
    else h = ((r - g) / d + 4) * 60;
  }
  const s = max === 0 ? 0 : d / max;
  const v = max;
  return { h: ((h % 360) + 360) % 360, s, v };
}

function hsvToHex(h: number, s: number, v: number): string {
  const nh = ((h % 360) + 360) % 360;
  const ns = Math.max(0, Math.min(1, s));
  const nv = Math.max(0, Math.min(1, v));
  const c = nv * ns;
  const x = c * (1 - Math.abs(((nh / 60) % 2) - 1));
  const m = nv - c;
  let r = 0, g = 0, b = 0;

  if (nh < 60) { r = c; g = x; b = 0; }
  else if (nh < 120) { r = x; g = c; b = 0; }
  else if (nh < 180) { r = 0; g = c; b = x; }
  else if (nh < 240) { r = 0; g = x; b = c; }
  else if (nh < 300) { r = x; g = 0; b = c; }
  else { r = c; g = 0; b = x; }

  const toHex = (n: number) =>
    Math.max(0, Math.min(255, Math.round((n + m) * 255)))
      .toString(16)
      .padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

// Cached static Hue Ring offscreen canvas (eliminates 360 arc() strokes per frame on 240Hz tablets!)
const WHEEL_SIZE = 196;
const CX = WHEEL_SIZE / 2;
const CY = WHEEL_SIZE / 2;
const OUTER_R = 92;
const INNER_R = 72;
const SCALE = 2;

let cachedRingCanvas: HTMLCanvasElement | null = null;
function getHueRingCanvas(): HTMLCanvasElement {
  if (cachedRingCanvas) return cachedRingCanvas;
  const c = document.createElement('canvas');
  c.width = WHEEL_SIZE * SCALE;
  c.height = WHEEL_SIZE * SCALE;
  const ctx = c.getContext('2d');
  if (ctx) {
    ctx.scale(SCALE, SCALE);
    for (let deg = 0; deg < 360; deg += 1) {
      const startAngle = ((deg - 1) * Math.PI) / 180;
      const endAngle = ((deg + 1) * Math.PI) / 180;
      ctx.beginPath();
      ctx.arc(CX, CY, (OUTER_R + INNER_R) / 2, startAngle, endAngle);
      ctx.strokeStyle = `hsl(${deg}, 100%, 50%)`;
      ctx.lineWidth = OUTER_R - INNER_R;
      ctx.stroke();
    }
  }
  cachedRingCanvas = c;
  return c;
}

export const ColorWheel: React.FC<ColorWheelProps> = ({ hex, onChange, onCommit }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [hsv, setHsv] = useState(() => hexToHsv(hex, 210));
  const [field, setField] = useState<FieldMode>(() => {
    const saved = preference<string>(modeKey, 'triangle');
    return saved === 'sphere' || saved === 'square' ? saved : 'triangle';
  });
  const drag = useRef<{ id: number; mode: 'ring' | 'field' } | null>(null);
  const [hexDraft, setHexDraft] = useState(hex.toUpperCase());
  const hsvRef = useRef(hsv);
  hsvRef.current = hsv;

  // Only resync internal HSV when prop `hex` changed EXTERNALLY (preserves exact Hue on white/black/gray!)
  useEffect(() => {
    setHexDraft(hex.toUpperCase());
    const currentHex = hsvToHex(hsvRef.current.h, hsvRef.current.s, hsvRef.current.v).toLowerCase();
    if (normalizeHex(hex).toLowerCase() !== currentHex) {
      setHsv((prev) => hexToHsv(hex, prev.h));
    }
  }, [hex]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.setTransform(SCALE, 0, 0, SCALE, 0, 0);
    ctx.clearRect(0, 0, WHEEL_SIZE, WHEEL_SIZE);
    ctx.drawImage(getHueRingCanvas(), 0, 0, WHEEL_SIZE, WHEEL_SIZE);
    const rad = hsv.h * Math.PI / 180;
    ctx.save();
    ctx.translate(CX, CY);
    if (field === 'triangle') ctx.rotate(rad);
    drawField(ctx, field, hsvToHex(hsv.h, 1, 1));
    const { x, y } = marker(field, hsv.s, hsv.v);
    indicatorAt(ctx, x, y);
    ctx.restore();

    function indicatorAt(context: CanvasRenderingContext2D, x: number, y: number) {
      context.beginPath();
      context.arc(x, y, 5.5, 0, Math.PI * 2);
      context.strokeStyle = '#fff';
      context.lineWidth = 2;
      context.stroke();
      context.beginPath();
      context.arc(x, y, 7, 0, Math.PI * 2);
      context.strokeStyle = '#000';
      context.lineWidth = 1;
      context.stroke();
    }
    const ringMid = (OUTER_R + INNER_R) / 2;
    const hx = CX + Math.cos(rad) * ringMid;
    const hy = CY + Math.sin(rad) * ringMid;
    indicatorAt(ctx, hx, hy);
  }, [hsv, field]);

  const updateFromPointer = (e: React.PointerEvent<HTMLCanvasElement>, start = false) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = (e.clientX - rect.left) * WHEEL_SIZE / Math.max(1, rect.width) - CX;
    const y = (e.clientY - rect.top) * WHEEL_SIZE / Math.max(1, rect.height) - CY;
    const current = hsvRef.current;
    const angle = field === 'triangle' ? current.h * Math.PI / 180 : 0;
    const localX = x * Math.cos(angle) + y * Math.sin(angle);
    const localY = y * Math.cos(angle) - x * Math.sin(angle);
    const sv = pickSV(field, localX, localY);
    if (start) {
      if (drag.current || e.button !== 0) return;
      const distance = Math.hypot(x, y);
      const hit = marker(field, sv.s, sv.v);
      const inside = Math.hypot(localX-hit.x, localY-hit.y) <= 4;
      if (!inside && (distance < INNER_R - 3 || distance > OUTER_R + 6)) return;
      drag.current = { id: e.pointerId, mode: inside ? 'field' : 'ring' };
      e.currentTarget.setPointerCapture(e.pointerId);
    }
    if (drag.current?.id !== e.pointerId) return;
    const next = drag.current.mode === 'ring'
      ? { ...current, h: (Math.atan2(y, x) * 180 / Math.PI + 360) % 360 }
      : { ...current, ...sv };
    hsvRef.current = next;
    setHsv(next);
    onChange(hsvToHex(next.h, next.s, next.v));
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (drag.current?.id !== e.pointerId) return;
    drag.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    const { h, s, v } = hsvRef.current;
    onCommit?.(hsvToHex(h, s, v));
  };

  const commitHexInput = () => {
    const clean = hexDraft.trim().replace(/^#/, '');
    if (/^[0-9a-fA-F]{3}$/.test(clean) || /^[0-9a-fA-F]{6}$/.test(clean)) {
      const normalized = normalizeHex(clean);
      setHsv((prev) => hexToHsv(normalized, prev.h));
      onChange(normalized);
      onCommit?.(normalized);
      setHexDraft(normalized.toUpperCase());
    } else {
      setHexDraft(hex.toUpperCase());
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8, padding: '8px 0' }}>
      <div role="group" aria-label="Formato do seletor de cores" style={{ display: 'flex', gap: 2 }}>
        {modes.map(([mode, label, Icon]) => (
          <button key={mode} type="button" aria-label={label} title={label}
            aria-pressed={field === mode} className={field === mode ? 'icon-btn active' : 'icon-btn'}
            onClick={() => { setField(mode); remember(modeKey, mode); }}>
            <Icon size={15} aria-hidden="true" />{mode === 'sphere' && '3D'}
          </button>
        ))}
      </div>
      <canvas
        ref={canvasRef}
        width={WHEEL_SIZE * SCALE}
        height={WHEEL_SIZE * SCALE}
        onPointerDown={e => updateFromPointer(e, true)}
        onPointerMove={e => { if (drag.current) updateFromPointer(e); }}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onLostPointerCapture={handlePointerUp}
        style={{ width: WHEEL_SIZE, cursor: 'crosshair', touchAction: 'none', maxWidth: '100%', height: 'auto' }}
      />
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, width: '100%', padding: '0 10px' }}>
        <div
          style={{
            width: 28,
            height: 22,
            borderRadius: 3,
            background: hex,
            border: '1px solid #555',
            flexShrink: 0
          }}
        />
        <input
          type="text"
          value={hexDraft}
          onChange={(e) => setHexDraft(e.target.value)}
          onBlur={commitHexInput}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              commitHexInput();
              e.currentTarget.blur();
            }
          }}
          title="Digite um código HEX (ex: #3A86FF)"
          className="harmony-input"
          style={{ width: 68, height: 22, fontSize: 10.5, fontFamily: 'monospace', padding: '0 4px' }}
        />
        <span style={{ fontSize: 9.5, color: '#888', marginLeft: 'auto', whiteSpace: 'nowrap' }}>
          H:{Math.round(hsv.h)}° S:{Math.round(hsv.s * 100)} V:{Math.round(hsv.v * 100)}
        </span>
      </div>
    </div>
  );
};
