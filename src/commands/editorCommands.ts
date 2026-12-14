import type { ToolId } from '../types/harmony';

const operations = {
  undo: 'undo',
  redo: 'redo',
  layer: 'addLayer',
  play: 'togglePlay',
  onion: 'toggleOnionSkin',
  duplicate: 'duplicateFrameToNext',
  prev: 'prevFrame',
  next: 'nextFrame',
  swap: 'swapColors',
  values: 'toggleGrayscaleMode'
} as const;

export type EditorCommand =
  | { kind: 'tool'; id: ToolId }
  | { kind: 'action'; id: keyof typeof operations };

type EditorTarget = {
  activeSceneId: string;
  setTool: (tool: ToolId) => void;
} & Record<typeof operations[keyof typeof operations], () => void>;

// Bind the scene, never a stale copy of its state.
export function commandsForScene(sceneId: string, current: () => EditorTarget) {
  return (command: EditorCommand): boolean => {
    const target = current();
    if (target.activeSceneId !== sceneId) return false;
    if (command.kind === 'tool') target.setTool(command.id);
    else target[operations[command.id]]();
    return true;
  };
}
