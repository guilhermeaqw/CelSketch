import React from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useHarmonyStore } from './store/useHarmonyStore';
import { lazy } from 'react';
const HsvModal = lazy(() =>
  import('./components/HsvModal').then((m) => ({ default: m.HsvModal }))
);
const LevelsModal = lazy(() =>
  import('./components/LevelsModal').then((m) => ({ default: m.LevelsModal }))
);
const BlurModal = lazy(() =>
  import('./components/BlurModal').then((m) => ({ default: m.BlurModal }))
);
const SettingsModal = lazy(() =>
  import('./components/SettingsModal').then((m) => ({ default: m.SettingsModal }))
);
const ExportModal = lazy(() =>
  import('./components/ExportModal').then((m) => ({ default: m.ExportModal }))
);
const ReferenceWindow = lazy(() =>
  import('./components/ReferenceWindow').then((m) => ({ default: m.ReferenceWindow }))
);
export const UnsavedCloseModal = lazy(() =>
  import('./components/UnsavedCloseModal').then((m) => ({ default: m.UnsavedCloseModal }))
);
export const NewProjectModal = lazy(() =>
  import('./components/NewProjectModal').then((m) => ({ default: m.NewProjectModal }))
);

export const LazyModalHost: React.FC<{ closeConfirmOpen: boolean; onCloseConfirm: () => void }> = ({
  closeConfirmOpen,
  onCloseConfirm
}) => {
  const {
    hsvModalOpen,
    levelsModalOpen,
    blurModalOpen,
    settingsModalOpen,
    newProjectModalOpen,
    exportModalOpen,
    referenceWindowOpen
  } = useHarmonyStore(
    useShallow((s) => ({
      hsvModalOpen: s.hsvModalOpen,
      levelsModalOpen: s.levelsModalOpen,
      blurModalOpen: s.blurModalOpen,
      settingsModalOpen: s.settingsModalOpen,
      newProjectModalOpen: s.newProjectModalOpen,
      exportModalOpen: s.exportModalOpen,
      referenceWindowOpen: s.referenceWindowOpen
    }))
  );

  return (
    <>
      {hsvModalOpen && <HsvModal />}
      {levelsModalOpen && <LevelsModal />}
      {blurModalOpen && <BlurModal />}
      {settingsModalOpen && <SettingsModal />}
      {newProjectModalOpen && <NewProjectModal />}
      {exportModalOpen && <ExportModal />}
      {referenceWindowOpen && <ReferenceWindow />}
      {closeConfirmOpen && <UnsavedCloseModal open={closeConfirmOpen} onClose={onCloseConfirm} />}
    </>
  );
};
