import { useLayoutEffect } from 'react';
import { useDesignPreview } from '../designPreview';
import { useLayoutStore, layoutForTheme } from '../store/panelLayout';
import type { WorkspaceName } from '../store/panelDock';
import './CorteDesk.css';

export function useCorteLayout(workspace: WorkspaceName) {
  const design = useDesignPreview();
  const active=useLayoutStore(s=>s.active);
  useLayoutEffect(() => {
    if (workspace==='illustration' && !active) {
      useLayoutStore.setState({ illustration: layoutForTheme() });
    }
  }, [design,workspace,active]);
  return design === 'corte' && workspace === 'illustration';
}
