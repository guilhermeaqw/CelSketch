export interface NewSceneSettings {
  name: string;
  width: number;
  height: number;
  fps: number;
  frames: number;
  dpi?: number;
  infiniteCanvas?: boolean;
  workspace?: 'animation'|'illustration';
}

export type LibraryAction = 'new' | 'warmup' | NewSceneSettings;
