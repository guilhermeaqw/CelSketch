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
  glitchPattern: 1, glitchShift: 0, glitchSize: 32, glitchSeed: 1,
  filmGrain: 0
};

export interface PostProcessPreset {
  id: string;
  label: string;
  desc: string;
  settings: PostProcessSettings;
}

export const GLITCH_PATTERNS = ['Fita VHS', 'Pacotes perdidos', 'Entrelinhas', 'Queda de sinal', 'Onda digital'];
function glitch(pattern:number, desc:string, shift:number, size:number, rgb:number, grain:number): PostProcessPreset {
  return {
    id:'glitch_'+pattern, label:GLITCH_PATTERNS[pattern-1], desc,
    settings:{...DEFAULT_POST_PROCESS, enabled:true, glitchPattern:pattern, glitchShift:shift,
      glitchSize:size, chromaticAberration:rgb, filmGrain:grain}
  };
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
  },
  glitch(1, 'Rasgos horizontais e ruído de fita', 38, 46, 3, 14),
  glitch(2, 'Blocos de imagem fora de posição', 64, 54, 0, 0),
  glitch(3, 'Linhas alternadas com separação RGB', 9, 24, 4, 0),
  glitch(4, 'Colunas que deslizam para baixo', 96, 26, 1, 0),
  glitch(5, 'Ondas em degraus e cores deslocadas', 27, 34, 5, 0)
];

