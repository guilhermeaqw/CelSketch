import type { CameraEffect, CameraEffectType } from '../types/harmony';

export interface CameraEffectPresetMeta {
  type: CameraEffectType;
  label: string;
  shortDesc: string;
  color: string;
  defaultDuration: number;
  defaultWholeScene: boolean;
  defaultIntensity: number;
  defaultSpeed: number;
}

export const CAMERA_EFFECT_PRESETS: CameraEffectPresetMeta[] = [
  {
    type: 'impact_shake',
    label: 'Shake de Impacto',
    shortDesc: 'Tranco forte de soco/explosão que amortece rápido',
    color: '#f59e0b',
    defaultDuration: 10,
    defaultWholeScene: false,
    defaultIntensity: 45,
    defaultSpeed: 1.4
  },
  {
    type: 'wind_sway',
    label: 'Vento Leve / Respiração',
    shortDesc: 'Balanço suave e orgânico dando vida à cena',
    color: '#34d399',
    defaultDuration: 48,
    defaultWholeScene: true,
    defaultIntensity: 25,
    defaultSpeed: 0.9
  },
  {
    type: 'handheld',
    label: 'Câmera na Mão',
    shortDesc: 'Micro-movimento realista estilo cinema/documentário',
    color: '#60a5fa',
    defaultDuration: 48,
    defaultWholeScene: true,
    defaultIntensity: 30,
    defaultSpeed: 1.0
  },
  {
    type: 'earthquake',
    label: 'Terremoto / Power-Up',
    shortDesc: 'Vibração contínua intensa (trem, motor, aura)',
    color: '#ef4444',
    defaultDuration: 24,
    defaultWholeScene: false,
    defaultIntensity: 55,
    defaultSpeed: 1.8
  },
  {
    type: 'punch_zoom',
    label: 'Zoom de Impacto',
    shortDesc: 'Tranco rápido de aproximação com retorno elástico',
    color: '#a855f7',
    defaultDuration: 12,
    defaultWholeScene: false,
    defaultIntensity: 40,
    defaultSpeed: 1.0
  },
  {
    type: 'heartbeat',
    label: 'Pulso / Batida',
    shortDesc: 'Dois pulsos rítmicos de tensão ou batida musical',
    color: '#ec4899',
    defaultDuration: 48,
    defaultWholeScene: true,
    defaultIntensity: 35,
    defaultSpeed: 1.0
  },
  {
    type: 'float_drift',
    label: 'Flutuar / Barco / Sonho',
    shortDesc: 'Movimento lento ondulante em figura-8',
    color: '#22d3ee',
    defaultDuration: 60,
    defaultWholeScene: true,
    defaultIntensity: 35,
    defaultSpeed: 0.75
  }
];

function deterministicNoise(t: number, seed: number): number {
  const s = seed * 13.37;
  return (
    Math.sin(t * 1.13 + s) * 0.48 +
    Math.sin(t * 2.71 + s * 1.9 + 1.4) * 0.32 +
    Math.cos(t * 5.17 - s * 0.7 + 2.8) * 0.2
  );
}

/**
 * Evaluates all active non-destructive camera effects at a given frame and returns
 * additive offsets (dx, dy, dRot) and multiplicative zoom factor (zoomMult).
 */
export function evaluateCameraEffects(
  effects: CameraEffect[] | undefined,
  frame: number
): { dx: number; dy: number; dRot: number; zoomMult: number } {
  if (!effects || effects.length === 0) {
    return { dx: 0, dy: 0, dRot: 0, zoomMult: 1 };
  }

  let dx = 0;
  let dy = 0;
  let dRot = 0;
  let zoomMult = 1;

  for (const fx of effects) {
    if (!fx.enabled) continue;
    const dur = Math.max(1, fx.duration || 1);
    if (!fx.wholeScene) {
      if (frame < fx.startFrame || frame > fx.startFrame + dur) continue;
    }

    const rel = fx.wholeScene ? frame - 1 : frame - fx.startFrame;
    const progress = fx.wholeScene ? 0 : Math.max(0, Math.min(1, rel / dur));
    const amp = Math.max(0, fx.intensity) / 100; // 0 .. 1
    const spd = Math.max(0.2, fx.speed || 1);
    const seed = fx.seed || 1;

    switch (fx.type) {
      case 'impact_shake': {
        // Sharp exponential decay impact hit (snaps to 0 at end)
        const decay = fx.wholeScene ? 1 : Math.pow(1 - progress, 1.85);
        const pxAmp = 75 * amp * decay;
        const phase = rel * 2.4 * spd + seed;
        const alt = rel % 2 === 0 ? 1 : -1;
        dx += alt * pxAmp * (0.65 + 0.35 * Math.sin(phase * 1.7));
        dy += -alt * pxAmp * 0.72 * (0.55 + 0.45 * Math.cos(phase * 2.1));
        dRot += alt * 4.2 * amp * decay;
        break;
      }
      case 'wind_sway': {
        // Gentle organic breeze / breathing camera
        const t = rel * 0.14 * spd;
        const env = fx.wholeScene
          ? 1
          : Math.sin(progress * Math.PI); // smooth fade in/out if bounded
        const pxAmp = 26 * amp * env;
        dx += (Math.sin(t + seed) * 0.7 + Math.sin(t * 0.47 + seed * 2) * 0.3) * pxAmp;
        dy += (Math.cos(t * 0.82 + seed * 1.3) * 0.65 + Math.sin(t * 1.55) * 0.35) * pxAmp * 0.65;
        dRot += Math.sin(t * 0.65 + seed) * 1.4 * amp * env;
        break;
      }
      case 'handheld': {
        // Natural multi-frequency handheld camera operator micro-drift
        const t = rel * 0.32 * spd;
        const env = fx.wholeScene ? 1 : Math.min(1, progress * 5, (1 - progress) * 5);
        const pxAmp = 34 * amp * env;
        dx += deterministicNoise(t, seed) * pxAmp;
        dy += deterministicNoise(t + 17.3, seed + 5) * pxAmp * 0.85;
        dRot += deterministicNoise(t * 0.6 + 3.1, seed + 11) * 1.8 * amp * env;
        break;
      }
      case 'earthquake': {
        // Heavy continuous rumble (fades in/out briefly on first & last 15% when bounded)
        const env = fx.wholeScene
          ? 1
          : Math.min(1, progress / 0.12, (1 - progress) / 0.15);
        const pxAmp = 52 * amp * Math.max(0, env);
        const f1 = rel * 3.1 * spd;
        dx += Math.sin(f1 * 1.9 + seed) * pxAmp;
        dy += Math.cos(f1 * 2.7 + seed * 1.5) * pxAmp * 0.85;
        dRot += Math.sin(f1 * 2.3 + seed * 0.8) * 2.6 * amp * Math.max(0, env);
        break;
      }
      case 'punch_zoom': {
        // Fast anime hit punch-in with smooth elastic settle back to 1.0x
        const t = fx.wholeScene ? ((rel * spd) % 24) / 24 : progress;
        const peak = t < 0.2 ? t / 0.2 : Math.pow(1 - (t - 0.2) / 0.8, 1.9);
        zoomMult *= 1 + 0.45 * amp * Math.max(0, peak);
        dRot += Math.sin(t * Math.PI * 2) * 1.6 * amp * Math.max(0, peak);
        break;
      }
      case 'heartbeat': {
        // Lub-dub rhythmic double pulse (24 frames per beat cycle at speed 1.0)
        const cycle = ((rel * spd) % 24) / 24;
        const pulse1 = Math.exp(-Math.pow((cycle - 0.12) / 0.055, 2));
        const pulse2 = 0.65 * Math.exp(-Math.pow((cycle - 0.28) / 0.06, 2));
        const pulse = Math.max(pulse1, pulse2);
        const env = fx.wholeScene ? 1 : Math.min(1, progress * 6, (1 - progress) * 6);
        zoomMult *= 1 + 0.16 * amp * pulse * env;
        dy += -8 * amp * pulse * env;
        break;
      }
      case 'float_drift': {
        // Slow dreamy figure-8 floating / boat sway
        const t = rel * 0.095 * spd;
        const env = fx.wholeScene ? 1 : Math.sin(progress * Math.PI);
        const pxAmp = 44 * amp * env;
        dx += Math.sin(t + seed) * pxAmp;
        dy += Math.sin(t * 2 + seed) * pxAmp * 0.55;
        dRot += Math.cos(t + seed) * 2.8 * amp * env;
        break;
      }
    }
  }

  return { dx, dy, dRot, zoomMult };
}
