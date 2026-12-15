import { useRef, useState } from 'react';
import { fromHex, modes, toHex, type Channels, type ColorMode } from './colorChannels';
import './ColorSliders.css';

const preference = 'celsketch.colorSliderMode';
function initialMode(): ColorMode {
  try {
    const saved = localStorage.getItem(preference);
    return modes.find(mode => mode === saved) ?? 'HSL';
  } catch { return 'HSL'; }
}

type Channel = [label: string, name: string, min: number, max: number, unit: string];
const hue: Channel = ['H', 'Matiz', 0, 360, '°'];
const saturation: Channel = ['S', 'Saturação', 0, 100, '%'];
const channels: Record<ColorMode, Channel[]> = {
  HSL: [hue, saturation, ['L', 'Luminosidade', 0, 100, '%']],
  RGB: [['R', 'Vermelho', 0, 255, ''], ['G', 'Verde', 0, 255, ''], ['B', 'Azul', 0, 255, '']],
  HSV: [hue, saturation, ['V', 'Valor', 0, 100, '%']],
  Lab: [['L*', 'Claridade', 0, 100, ''], ['a*', 'Verde a vermelho', -128, 127, ''], ['b*', 'Azul a amarelo', -128, 127, '']]
};

interface Props {
  hex: string;
  onChange: (hex: string) => void;
  onCommit: (hex: string) => void;
}

export function ColorSliders({ hex, onChange, onCommit }: Props) {
  const [mode, setMode] = useState(initialMode);
  const [draft, setDraft] = useState(() => ({ hex, values: fromHex(hex, mode) }));
  const pending = useRef<string | null>(null);
  const polar = mode === 'HSL' || mode === 'HSV';
  // Retain the exact channels across hex rounding, grays and clipped Lab colors.
  if (draft.hex !== hex) {
    setDraft({ hex, values: fromHex(hex, mode, polar ? draft.values[0] : undefined) });
  }

  function select(next: ColorMode) {
    if (next === mode) return;
    setDraft({ hex, values: fromHex(hex, next, polar ? draft.values[0] : undefined) });
    setMode(next);
    try { localStorage.setItem(preference, next); } catch { /* Session only. */ }
  }

  function commit() {
    if (pending.current) onCommit(pending.current);
    pending.current = null;
  }

  return <div className="cs-color-sliders">
    <div role="group" aria-label="Modelo de cor">
      {modes.map(m => <button key={m} type="button" aria-pressed={mode === m}
        onClick={() => select(m)}>{m}</button>)}
    </div>
    <div className="cs-channel-list">
      {channels[mode].map(([label, name, min, max, unit], i) => {
        function withValue(value: number) {
          const next: Channels = [...draft.values];
          next[i] = value;
          return next;
        }
        const stops = Array.from({ length: 13 }, (_, j) => {
          const value = min + (max-min)*j/12;
          return polar && i === 0 ? toHex([value, 100, 50], 'HSL') : toHex(withValue(value), mode);
        });
        const value = Math.round(draft.values[i]);
        return <label key={label}>
          <span>{label}</span>
          <input type="range" min={min} max={max} value={value} aria-label={name}
            aria-valuetext={value + unit} style={{ backgroundImage: 'linear-gradient(to right,' + stops.join(',') + ')' }}
            onChange={event => {
              const values = withValue(event.currentTarget.valueAsNumber);
              const color = toHex(values, mode);
              setDraft({ hex: color, values });
              pending.current = color;
              onChange(color);
            }}
            onPointerUp={commit} onPointerCancel={commit} onKeyUp={commit} onBlur={commit}
          />
          <span>{value}{unit}</span>
        </label>;
      })}
    </div>
  </div>;
}
