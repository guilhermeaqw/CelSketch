// Temporary Alt eyedropper state, reconciled from every signal that can
// prove whether Alt is physically held.
//
// The keyup for Alt is easy to lose: Alt+Tab, focus moving to a modal or
// text field, pointer capture during a pick drag, or the OS swallowing the
// release. Trusting keydown/keyup alone left the eyedropper active after
// Alt was released, and pointermove then kept sampling (and blocked the
// brush) because it read the stale state instead of the event. Every
// keyboard and pointer event carries the live modifier in altKey, so any
// event can repair the state; blur/hidden always release it.

export type AltSignal =
  | { type: 'keydown' | 'keyup'; key: string; altKey: boolean }
  | { type: 'pointer'; altKey: boolean }
  | { type: 'blur' | 'hidden' | 'pagehide' };

// The Alt state this signal proves, or null when it proves nothing.
export function altHeldFromSignal(signal: AltSignal): boolean | null {
  switch (signal.type) {
    case 'blur':
    case 'hidden':
    case 'pagehide':
      return false;
    case 'pointer':
      return signal.altKey;
    case 'keydown':
      // Alt itself, or any key pressed while Alt is down (altKey stays set).
      return signal.key === 'Alt' || signal.altKey;
    case 'keyup':
      // Releasing Alt ends the pick even if a stale altKey flag rides along;
      // releasing another key keeps it only while Alt is still down.
      return signal.key === 'Alt' ? false : signal.altKey;
  }
}

export function nextAltHeld(current: boolean, signal: AltSignal): boolean {
  return altHeldFromSignal(signal) ?? current;
}

// Apply a signal to React state setters. Returns the proven state (or the
// current one) so callers can use it for the event being handled right now,
// without waiting for the state update to render. Callers that do not know
// the current state pass the opposite of the proven value, which forces the
// setters; React bails out when the value is already correct. The preview
// is only cleared on a held -> released transition, so the eyedropper tool
// (which does not depend on Alt) keeps its swatch.
export function reconcileAltHeld(
  current: boolean,
  signal: AltSignal,
  setAltHeld: (held: boolean) => void,
  clearPreview: () => void
): boolean {
  const next = nextAltHeld(current, signal);
  if (next !== current) setAltHeld(next);
  if (current && !next) clearPreview();
  return next;
}
