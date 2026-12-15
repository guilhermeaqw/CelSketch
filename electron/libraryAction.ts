export interface NewSceneSettings {
  name: string;
  width: number;
  height: number;
  fps: number;
  frames: number;
  infiniteCanvas?: boolean;
}

export type LibraryAction = 'new' | 'warmup' | NewSceneSettings;
