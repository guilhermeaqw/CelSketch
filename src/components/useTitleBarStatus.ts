import { useShallow } from 'zustand/react/shallow';
import { useHarmonyStore } from '../store/useHarmonyStore';
import { hasActivePostProcess } from '../utils/postProcessUtils';
import { countPendingTasks } from '../utils/notesUtils';

export function useTitleBarStatus() {
  return useHarmonyStore(
    useShallow((s) => ({
      projectName: s.projectName,
      projectPath: s.projectPath,
      infiniteCanvas: s.infiniteCanvas,
      canvasWidth: s.canvasWidth,
      canvasHeight: s.canvasHeight,
      showGrid: s.showGrid,
      perspectiveMode: s.perspectiveMode,
      symmetryMode: s.symmetryMode,
      showCameraFrame: s.showCameraFrame,
      showSafeArea: s.showSafeArea,
      cameraViewMode: s.cameraViewMode,
      hasCameraLayer: s.layers.some((l) => l.type === 'camera' && l.visible),
      postProcessActive: hasActivePostProcess(s.postProcess),
      lightTable: s.lightTable,
      onionSkin: s.onionSkin,
      rotation: s.rotation,
      autoSaveEnabled: s.autoSaveEnabled,
      autoSaveIntervalSec: s.autoSaveIntervalSec,
      timelapseRecording: s.timelapseRecording,
      timelapseRootDir: s.timelapseRootDir,
      timelapseCount: s.timelapseCount,
      referenceWindowOpen: s.referenceWindowOpen,
      notesPanelOpen: s.notesPanelOpen,
      pendingSceneTasks: countPendingTasks(s.sceneNotes),
      canUndo: s.undoStack.length > 0,
      canRedo: s.redoStack.length > 0
    }))
  );
}
