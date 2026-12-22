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
  filmGrain: number;
}
