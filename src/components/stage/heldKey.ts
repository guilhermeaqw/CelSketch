// Held-key state with release debounce. Holding a key can produce
// keyup/keydown pairs (key repeat on some keyboards/drivers, focus
// churn in Electron); without the debounce the bottom hint popup
// flickers on every pair. A real release still clears after `delay`.
export function createHeldKey(onChange:(held:boolean)=>void, delay=150) {
  let held = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const clearTimer = () => { if (timer) { clearTimeout(timer); timer = undefined; } };
  return {
    down(_repeat=false) {
      clearTimer();
      if (held) return;
      held = true;
      onChange(true);
    },
    up() {
      if (!held || timer) return;
      timer = setTimeout(() => { timer = undefined; held = false; onChange(false); }, delay);
    },
    release() {
      clearTimer();
      if (!held) return;
      held = false;
      onChange(false);
    },
    dispose: clearTimer,
  };
}
