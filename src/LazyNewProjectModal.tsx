import React, { lazy, Suspense } from 'react';
import { useHarmonyStore } from './store/useHarmonyStore';

const NewProjectModal = lazy(() =>
  import('./components/NewProjectModal').then(m => ({ default: m.NewProjectModal }))
);

export function LazyNewProjectModal(props: React.ComponentProps<typeof NewProjectModal>) {
  const open = useHarmonyStore(state => state.newProjectModalOpen);
  if (!open) return null;
  return (
    <Suspense fallback={null}>
      <NewProjectModal {...props} />
    </Suspense>
  );
}
