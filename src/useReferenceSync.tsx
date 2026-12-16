import { useEffect } from 'react';
import { useHarmonyStore } from './store/useHarmonyStore';
import { referenceView } from './EditorStatus';

export function useReferenceSync(showWelcome:boolean,activeSceneId:ReturnType<typeof useHarmonyStore.getState>["activeSceneId"]) {
  const referencePath = useHarmonyStore(s => s.projectPath);
  // Switch the native placement and board together, including the first save of a new tab.
  useEffect(() => {
    if (showWelcome) return;
    const board = useHarmonyStore.getState().referenceBoard;
    window.harmonyAPI?.refSetBoardState?.(
      JSON.stringify({
        items: board?.items || [],
        groups: board?.groups || [],
        grayscale: Boolean(board?.grayscale),
        view: referenceView(referencePath, board?.view)
      }), activeSceneId, referencePath
    ).catch(() => {});
  }, [activeSceneId, referencePath, showWelcome]);

}
