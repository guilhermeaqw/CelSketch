export type GraphicsPreference = 'auto' | 'cpu' | 'gpu' | 'hybrid';

const key = 'studio.graphicsPreference';

function normalize(value: unknown): GraphicsPreference {
  return value === 'cpu' || value === 'gpu' || value === 'hybrid' ? value : 'auto';
}

function load(): GraphicsPreference {
  try {
    return normalize(localStorage.getItem(key));
  } catch {
    return 'auto';
  }
}

let preference = load();

let profileFilters: (() => GraphicsPreference) | undefined;
export function useProfileFilters(resolve: () => GraphicsPreference) {
  profileFilters = resolve;
}

export function getGraphicsPreference(): GraphicsPreference {
  return profileFilters?.() ?? preference;
}

export function setGraphicsPreference(value: GraphicsPreference): void {
  preference = normalize(value);
  try {
    localStorage.setItem(key, preference);
  } catch {
    // The current session still honors the selection when storage is blocked.
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('storage', event => {
    if (event.key === key || event.key === null) preference = load();
  });
}
