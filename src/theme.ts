const themeKey = 'celsketch.theme';
const paletteKey = 'celsketch.palette';

export const styles = {
  studio: ['Estúdio', '#2585ff', '#145eb8', '#657690'],
  ocean: ['Oceano', '#32d4bf', '#00756c', '#008ba5'],
  plum: ['Ameixa', '#c69aff', '#753aba', '#9951bf']
} as const;

export interface Theme {
  light: boolean;
  style: keyof typeof styles;
  gradient: 'off' | 'horizontal' | 'diagonal';
  accent?: string;
  tint?: string;
}

export const defaultTheme: Theme = { light: false, style: 'studio', gradient: 'off' };
let current = defaultTheme;
const listeners = new Set<() => void>();
export const getTheme = () => current;
export function subscribeTheme(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function colors(theme: Theme) {
  const preset = styles[theme.style];
  return {
    accent: theme.accent ?? preset[theme.light ? 2 : 1],
    tint: theme.tint ?? preset[3]
  };
}

function applyTheme(theme: Theme) {
  current = theme;
  const root = document.documentElement;
  if (theme.light) root.dataset.theme = 'light';
  else delete root.dataset.theme;
  const { accent, tint } = colors(theme);
  root.style.setProperty('--accent-blue', accent);
  root.style.setProperty('--theme-tint', tint);
  root.toggleAttribute('data-tinted', theme.style !== 'studio' || !!theme.tint);
  root.dataset.gradient = theme.gradient;
  listeners.forEach(listener => listener());
}

const validColor = (value: unknown) =>
  typeof value === 'string' && /^#[a-f0-9]{6}$/i.test(value) ? value : undefined;

function restoreTheme() {
  let light = current.light;
  try {
    light = localStorage.getItem(themeKey) === 'light';
    const data = JSON.parse(localStorage.getItem(paletteKey) || '{}');
    applyTheme({
      light,
      style: data.style === 'ocean' || data.style === 'plum' ? data.style : 'studio',
      gradient: data.gradient === 'horizontal' || data.gradient === 'diagonal' ? data.gradient : 'off',
      accent: validColor(data.accent),
      tint: validColor(data.tint)
    });
  } catch {
    applyTheme({ ...current, light });
  }
}

export function setTheme(theme: Theme) {
  applyTheme(theme);
  const { light, ...palette } = theme;
  try {
    localStorage.setItem(themeKey, light ? 'light' : 'dark');
    localStorage.setItem(paletteKey, JSON.stringify(palette));
  } catch {
    // The selection still applies for this session.
  }
}

export function toggleTheme() {
  setTheme({ ...current, light: !current.light });
}

restoreTheme();
window.addEventListener('storage', event => {
  if (event.key === themeKey || event.key === paletteKey || event.key === null) restoreTheme();
});
