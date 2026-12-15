import { evaluate, type Program } from './brushProgram';
import type { Stamp } from './stampLibrary';

export function stampTransform(
  stamp: Stamp, p: number, x: number, y: number, seed: number, elapsedMs: number, diameter: number,
) {
  const m = stamp.modulation;
  if (!m) return { dx: 0, dy: 0, angle: 0, sx: 1, sy: 1 };

  function centered(code?: Program) {
    if (!code?.length) return 0;
    const value = evaluate(code, p, x, y, seed, elapsedMs);
    return Number.isFinite(value) ? Math.max(0, Math.min(1, value)) - 0.5 : 0;
  }

  // Preserve area while varying sx / sy from 0.5 to 2.
  const sx = 2 ** centered(m.aspect);
  return {
    dx: centered(m.x) * diameter,
    dy: centered(m.y) * diameter,
    angle: centered(m.rotation) * 2 * Math.PI,
    sx,
    sy: 1 / sx,
  };
}
