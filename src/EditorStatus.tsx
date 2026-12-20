import React from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useHarmonyStore } from './store/useHarmonyStore';

export const StatusBarFrame: React.FC = () => {
  const { fps, currentFrame } = useHarmonyStore(
    useShallow((s) => ({ fps: s.fps, currentFrame: s.currentFrame }))
  );
  return (
    <>
      <span>{fps} fps</span>
      <strong>Quadro {currentFrame}</strong>
    </>
  );
};

export function referenceView(path: string | null, incoming?: unknown) {
  try {
    const key = 'celsketch.reference.view:' + path;
    const value = incoming ?? (path && JSON.parse(localStorage.getItem(key) || 'null'));
    if (!Number.isFinite(value?.zoom) || !Number.isFinite(value?.pan?.x) || !Number.isFinite(value?.pan?.y)) return;
    const view = {zoom: Math.min(12, Math.max(.01, value.zoom)), pan: {x: value.pan.x, y: value.pan.y}};
    if (path && incoming) localStorage.setItem(key, JSON.stringify(view));
    return view;
  } catch { return undefined; }
}
