export interface PostProcessSettings {
  enabled: boolean;
  bloomIntensity: number;
  bloomRadius: number;
  bloomThreshold: number;
  chromaticAberration: number;
  vignette: number;
  motionBlur: number;
  motionBlurAngle: number;
  focusBlur?: number;
  focusX?: number;
  focusY?: number;
  focusRadius?: number;
  glitchPattern?: number;
  glitchShift?: number;
  glitchSize?: number;
  glitchSeed?: number;
  glitchInterval?: number;
  creativeStyle?: number;
  creativeAmount?: number;
  creativeDensity?: number;
  creativeSize?: number;
  creativeDirection?: number;
  creativeColorA?: number;
  creativeColorB?: number;
  filmGrain: number;
}
