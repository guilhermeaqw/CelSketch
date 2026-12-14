const themeKey = 'celsketch.theme';

function applyTheme(light: boolean) {
  const root = document.documentElement;
  if (light) root.dataset.theme = 'light';
  else delete root.dataset.theme;
}

function restoreTheme() {
  try {
    applyTheme(localStorage.getItem(themeKey) === 'light');
  } catch {
    // Storage may be unavailable. Keep the current window usable.
  }
}

export function toggleTheme() {
  const light = document.documentElement.dataset.theme !== 'light';
  applyTheme(light);
  try {
    localStorage.setItem(themeKey, light ? 'light' : 'dark');
  } catch {
    // The selection still applies for this session.
  }
}

restoreTheme();
window.addEventListener('storage', (event) => {
  if (event.key === themeKey || event.key === null) restoreTheme();
});
