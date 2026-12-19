import { discardSceneRecovery } from './utils/projectSave';
import { useHarmonyStore } from './store/useHarmonyStore';
import { projectDrop } from './components/projectImageDrop';
import { Plus, X } from 'lucide-react';

type SceneState = Pick<ReturnType<typeof useHarmonyStore.getState>,
  'openScenes' | 'activeSceneId' | 'isDirty' | 'switchSceneTab' | 'closeSceneTab'>;

interface SceneTabsProps extends SceneState {
  sceneStrip: React.RefObject<HTMLDivElement>;
  setReturningToLibrary: (returning: boolean) => void;
}

export function SceneTabs({
  sceneStrip, openScenes, activeSceneId, isDirty, switchSceneTab, closeSceneTab, setReturningToLibrary
}: SceneTabsProps) {
  return (
    <div {...projectDrop()} className="scene-strip" ref={sceneStrip} role="group" aria-label="Cenas abertas">
      {openScenes.map((scene) => {
        const isActive = scene.id === activeSceneId;
        const tabDirty = isActive ? isDirty : scene.isDirty;
        return (
          <div
            key={scene.id}
            onClick={() => switchSceneTab(scene.id)}
            className={`panel-tab ${isActive ? 'active' : ''}`}
          >
            <button
              className="scene-name"
              aria-pressed={isActive}
              title={scene.name + '.celsketch'}
            >
              <span>{scene.name}</span>
              {tabDirty && <b aria-label="Alterações não salvas">*</b>}
            </button>
            <button
              className="scene-close"
              aria-label={'Fechar cena ' + scene.name}
              onClick={async (e) => {
                e.stopPropagation();
                if (tabDirty) {
                  const ok = window.confirm(
                    `A cena "${scene.name}" tem alterações não salvas. Deseja fechar mesmo assim?`
                  );
                  if (!ok) return;
                }
                const api = window.harmonyAPI;
                const last = openScenes.length === 1 && api?.openLauncher && api.confirmClose;
                if (last) setReturningToLibrary(true);
                await (await import('./components/canvas/useTimelapseCapture')).flushRecording();
                closeSceneTab(scene.id);
                void discardSceneRecovery(scene.id).catch(console.warn).then(async () => {
                  if (!last || useHarmonyStore.getState().openScenes.length) return;
                  const result = await api.openLauncher!();
                  if (result.ok && !useHarmonyStore.getState().openScenes.length) {
                    await api.confirmClose!(false);
                  }
                }).catch(console.warn).finally(() => setReturningToLibrary(false));
              }}
              title="Fechar cena"
            >
              <X size={11} />
            </button>
          </div>
        );
      })}
      <button
        onClick={() => useHarmonyStore.getState().setNewProjectModalOpen(true)}
        title="Nova cena em nova aba (Ctrl+N)"
        className="scene-add"
      >
        <Plus size={13} />
      </button>
    </div>
  );
}
