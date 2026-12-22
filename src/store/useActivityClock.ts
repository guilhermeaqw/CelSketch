import { useEffect } from 'react';
import { useHarmonyStore } from './useHarmonyStore';
import { createActivityClock } from './activityClock';

let current: ReturnType<typeof createActivityClock> | undefined;
export function projectTimeMs() { return current?.elapsed() ?? 0; }

export function useActivityClock() {
  useEffect(() => {
    const focused = () => document.hasFocus() && !document.hidden;
    const clock = createActivityClock(useHarmonyStore.getState(), focused());
    current = clock;
    const stop = useHarmonyStore.subscribe(next => clock.update(next));
    const interact = () => clock.interact();
    const focus = () => clock.focus(focused());
    const exit = () => clock.flush();
    const events = ['pointerdown', 'pointermove', 'keydown', 'wheel'];
    events.forEach(name => window.addEventListener(name, interact, true));
    window.addEventListener('focus', focus);
    window.addEventListener('blur', focus);
    document.addEventListener('visibilitychange', focus);
    window.addEventListener('pagehide', exit);
    const timer = window.setInterval(exit, 10000);
    return () => {
      if (current === clock) current = undefined;
      stop();
      clearInterval(timer);
      exit();
      events.forEach(name => window.removeEventListener(name, interact, true));
      window.removeEventListener('focus', focus);
      window.removeEventListener('blur', focus);
      document.removeEventListener('visibilitychange', focus);
      window.removeEventListener('pagehide', exit);
    };
  }, []);
}
