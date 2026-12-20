// Pan/zoom/rotate writes go through the store, and every store write
// re-renders CanvasStage and repaints the whole canvas from an effect.
// Pointer and wheel input can fire several times per display frame
// (touchpad wheel, high-rate pen), and those intermediate writes are
// never presented: the compositor only shows the last one per vsync.
//
// Coalesce view writes to at most two per frame, with no added latency
// for the common case: the first write of a frame applies immediately
// (leading edge, exactly like before), later writes in the same frame
// collapse by key into one trailing apply at the next animation frame.
// A trailing write flushes synchronously on pointerdown/pointerup/
// keydown, so input handlers that read pan/zoom (starting a stroke,
// keyboard zoom, ending a pan) never see a stale view.
export type ViewFrameHost = {
  request: (cb: () => void) => number;
  cancel: (id: number) => void;
  // Register flush triggers; returns the unregister function.
  onFlush: (flush: () => void) => () => void;
};

function browserHost(): ViewFrameHost | null {
  if (typeof window === 'undefined' || typeof window.requestAnimationFrame !== 'function') return null;
  return {
    request: (cb) => window.requestAnimationFrame(cb),
    cancel: (id) => window.cancelAnimationFrame(id),
    onFlush: (flush) => {
      const events = ['pointerdown', 'pointerup', 'pointercancel', 'keydown'] as const;
      // Capture on window: flush before React handlers on the canvas read
      // the view for the gesture that is starting or ending.
      for (const type of events) window.addEventListener(type, flush, true);
      const onVisibility = () => {
        if (document.visibilityState === 'hidden') flush();
      };
      document.addEventListener('visibilitychange', onVisibility);
      return () => {
        for (const type of events) window.removeEventListener(type, flush, true);
        document.removeEventListener('visibilitychange', onVisibility);
      };
    }
  };
}

export function createViewCoalescer(host: ViewFrameHost | null = browserHost()) {
  const trailing = new Map<string, () => void>();
  let frame = 0;
  let stopListening: (() => void) | null = null;

  function teardown() {
    if (frame) host?.cancel(frame);
    frame = 0;
    stopListening?.();
    stopListening = null;
  }

  function flush() {
    if (!trailing.size) {
      teardown();
      return;
    }
    const applies = [...trailing.values()];
    trailing.clear();
    teardown();
    let error: unknown;
    for (const apply of applies) {
      try {
        apply();
      } catch (e) {
        error ??= e;
      }
    }
    if (error) throw error;
  }

  function queue(key: string, apply: () => void) {
    if (!host) {
      apply();
      return;
    }
    if (!frame) {
      // Leading edge: apply now, then hold the frame window open so
      // further writes this frame collapse into the trailing apply.
      frame = host.request(() => {
        frame = 0;
        flush();
      });
      apply();
      return;
    }
    trailing.set(key, apply);
    stopListening ??= host.onFlush(flush);
  }

  return { queue, flush };
}

// Shared by every stage view writer so pan, wheel zoom and rotate share
// one frame budget instead of each getting its own.
export const stageViewFrame = createViewCoalescer();
