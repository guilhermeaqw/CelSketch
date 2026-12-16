import React from 'react';
import { colors, defaultTheme, getTheme, setTheme, styles, subscribeTheme, type Theme } from '../theme';
import { RotateCcw } from 'lucide-react';

export function ThemeSettings() {
  const theme = React.useSyncExternalStore(subscribeTheme, getTheme);
  const palette = colors(theme);
  return (
    <div className="cs-theme">
      <fieldset>
        <legend>Aparência</legend>
        <div className="cs-modes">
          {['Escuro', 'Claro'].map((label, index) => (
            <label key={label}>
              <input type="radio" name="appearance" checked={theme.light === Boolean(index)}
                onChange={() => setTheme({ ...theme, light: Boolean(index) })} />
              <span>{label}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <label className="cs-pref"><span>Estilo</span>
        <select value={theme.style} onChange={event => setTheme({
          light: theme.light, gradient: theme.gradient, style: event.target.value as Theme['style']
        })}>
          {Object.entries(styles).map(([key, [label]]) => <option key={key} value={key}>{label}</option>)}
        </select>
      </label>
      <label className="cs-pref"><span>Gradiente</span>
        <select value={theme.gradient} onChange={event =>
          setTheme({ ...theme, gradient: event.target.value as Theme['gradient'] })}>
          <option value="off">Sem gradiente</option>
          <option value="horizontal">Horizontal</option>
          <option value="diagonal">Diagonal</option>
        </select>
      </label>
      <div className="cs-pref">
        {(['accent', 'tint'] as const).map(key => (
          <label key={key}>
            <input type="color" value={palette[key]}
              onChange={event => setTheme({ ...theme, [key]: event.target.value })} />
            {key === 'accent' ? 'Destaque' : 'Tom dos painéis'}
          </label>
        ))}
      </div>
      <button type="button" onClick={() => setTheme(defaultTheme)}>
        <RotateCcw size={14} /> Restaurar tema padrão
      </button>
    </div>
  );
}
