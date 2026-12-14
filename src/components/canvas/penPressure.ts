export type PressureInput = {
  pointerType?: string;
  pressure?: number;
};

export function resolvePressure(input: PressureInput, enabled: boolean): number {
  if (!enabled) return 1;
  const { pointerType, pressure } = input;
  const isPen = pointerType === 'pen';
  // Keep pen touch-down and lift-off light, including missing or NaN readings.
  if (pressure === undefined || !(pressure > 0)) return isPen ? 0.05 : 1;
  // Some tablet drivers report real pressure as mouse or touch.
  if (!isPen && (pressure === 0.5 || pressure === 1)) return 1;
  return Math.max(0.02, Math.min(1, pressure));
}

export function steadyStrokePressure(pressure: number | undefined, enabled: boolean): number {
  return enabled ? Math.max(0.55, pressure ?? 1) : 1;
}

export function interpolatePressure(from: number, to: number, fraction: number): number {
  return from + (to - from) * fraction;
}

export function taperedEndPressure(start: number, target: number | undefined, enabled: boolean): number {
  return enabled ? Math.min(start, Math.max(0.03, (target ?? start) * 0.5)) : 1;
}
