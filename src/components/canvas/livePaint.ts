// A single pending frame per stage. Resolve the latest paint callback at dispatch.
export function createLivePaint(clock: Pick<Window, 'requestAnimationFrame' | 'cancelAnimationFrame'>) {
  let pending: number | null = null;
  const drawStageRef = { current: null as (() => void) | null };

  function cancelLivePaint() {
    if (pending === null) return;
    clock.cancelAnimationFrame(pending);
    pending = null;
  }

  function scheduleLivePaint() {
    if (pending !== null) return;
    pending = clock.requestAnimationFrame(() => {
      pending = null;
      drawStageRef.current?.();
    });
  }

  return { drawStageRef, cancelLivePaint, scheduleLivePaint };
}
