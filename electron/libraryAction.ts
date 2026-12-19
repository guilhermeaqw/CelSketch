export interface ImageProject {
  name: string;
  width: number;
  height: number;
  imageDataUrl: string;
}

export interface NewSceneSettings {
  imageDataUrl?: string;
  otherImages?: ImageProject[];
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
