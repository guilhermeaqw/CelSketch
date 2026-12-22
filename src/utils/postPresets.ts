import type { PostProcessSettings } from '../types/harmony';

export const DEFAULT_POST_PROCESS: PostProcessSettings = {
  enabled: false,
  bloomIntensity: 0,
  bloomRadius: 14,
  bloomThreshold: 175,
  chromaticAberration: 0,
  vignette: 0,
  motionBlur: 0,
  motionBlurAngle: 0,
  focusBlur: 0, focusX: 50, focusY: 50, focusRadius: 18,
  filmGrain: 0
};

export interface PostProcessPreset {
  id: string;
  label: string;
  desc: string;
  settings: PostProcessSettings;
}

export const POST_PROCESS_PRESETS: PostProcessPreset[] = [
  {
    id: 'anime_bloom',
    label: 'Anime Bloom (Shinkai)',
    desc: 'Brilho difuso luminoso nas altas luzes + vinheta leve',
    settings: {
      enabled: true,
      bloomIntensity: 55,
      bloomRadius: 18,
      bloomThreshold: 170,
      chromaticAberration: 1.5,
      vignette: 22,
      motionBlur: 0,
      motionBlurAngle: 0,
      filmGrain: 6
    }
  },
  {
    id: 'impact_rgb',
    label: 'Impacto Cromático',
    desc: 'Aberração cromática forte + glow intenso para golpes',
    settings: {
      enabled: true,
      bloomIntensity: 45,
      bloomRadius: 12,
      bloomThreshold: 165,
      chromaticAberration: 8,
      vignette: 32,
      motionBlur: 0,
      motionBlurAngle: 0,
      filmGrain: 8
    }
  },
  {
    id: 'speed_action',
    label: 'Ação / Velocidade',
    desc: 'Motion blur horizontal + leve separação cromática',
    settings: {
      enabled: true,
      bloomIntensity: 25,
      bloomRadius: 10,
      bloomThreshold: 185,
      chromaticAberration: 3,
      vignette: 20,
      motionBlur: 10,
      motionBlurAngle: 0,
      filmGrain: 4
    }
  },
  {
    id: 'cinema_90s',
    label: 'Anime Anos 90 / Filme',
    desc: 'Glow suave analógico + grão de película + vinheta',
    settings: {
      enabled: true,
      bloomIntensity: 38,
      bloomRadius: 16,
      bloomThreshold: 180,
      chromaticAberration: 2,
      vignette: 38,
      motionBlur: 0,
      motionBlurAngle: 0,
      filmGrain: 18
    }
  }
];

