// Intersection alone stays true behind another editor window.
const intersecting = new Set<(active: boolean) => void>();
function windowActive() {
  return typeof document === 'undefined' || (!document.hidden && document.hasFocus());
}
function refreshActivity() {
  const active = windowActive();
  intersecting.forEach(update => update(active));
}
export function setIntersecting(update: (active: boolean) => void, visible: boolean) {
  if (visible === intersecting.has(update)) return;
  if (visible) {
    if (!intersecting.size && typeof document !== 'undefined') {
      window.addEventListener('focus', refreshActivity);
      window.addEventListener('blur', refreshActivity);
      document.addEventListener('visibilitychange', refreshActivity);
    }
    intersecting.add(update);
    update(windowActive());
  } else {
    intersecting.delete(update);
    if (!intersecting.size && typeof document !== 'undefined') {
      window.removeEventListener('focus', refreshActivity);
      window.removeEventListener('blur', refreshActivity);
      document.removeEventListener('visibilitychange', refreshActivity);
    }
    update(false);
  }
}
