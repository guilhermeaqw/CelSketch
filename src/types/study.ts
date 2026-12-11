export type Vec = [number, number, number];
export type Limb = 'leftHand' | 'rightHand' | 'leftFoot' | 'rightFoot';
export interface Study {
  model: 'head' | 'figure';
  x: number;
  y: number;
  size: number;
  yaw: number;
  pitch: number;
  headTurn: number;
  lean: number;
  light: [number, number];
  intensity: number;
  opacity: number;
  targets: Record<Limb, Vec>;
  bends: Record<Limb, number>;
}
export interface SavedStudy extends Study { preview: string }
export function newStudy(width: number, height: number): Study {
  return { model: 'head', x: width/2, y: height/2, size: Math.min(width,height)*0.85,
    yaw: 22, pitch: 0, headTurn: 0, lean: 0, light: [-0.55,-0.7], intensity: 0.85, opacity: 0.7,
    targets: { leftHand: [-0.49,0.16,0.08], rightHand: [0.49,0.16,0.08], leftFoot: [-0.2,0.89,0.04], rightFoot: [0.2,0.89,0.04] },
    bends: {leftHand:0,rightHand:0,leftFoot:0,rightFoot:0} };
}

