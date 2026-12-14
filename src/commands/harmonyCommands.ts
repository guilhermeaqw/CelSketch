import { useHarmonyStore } from '../store/useHarmonyStore';
import { commandsForScene } from './editorCommands';

export function currentSceneCommands() {
  const current = useHarmonyStore.getState;
  return commandsForScene(current().activeSceneId, current);
}
