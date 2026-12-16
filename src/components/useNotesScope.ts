import { useMemo, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useHarmonyStore } from '../store/useHarmonyStore';
import type { SceneNotesData } from '../types/harmony';
import { normalizeSceneNotes } from '../utils/notesUtils';

const GLOBAL_NOTES_KEY = 'celsketch_global_notes_v1';

function loadGlobalNotes(): SceneNotesData {
  try {
    const raw = localStorage.getItem(GLOBAL_NOTES_KEY);
    if (!raw) return normalizeSceneNotes(null);
    return normalizeSceneNotes(JSON.parse(raw));
  } catch {
    return normalizeSceneNotes(null);
  }
}

function saveGlobalNotes(data: SceneNotesData): void {
  try {
    localStorage.setItem(GLOBAL_NOTES_KEY, JSON.stringify(data));
  } catch {
    // ignore storage errors
  }
}

export function useNotesScope() {
  const { activeSceneId, projectName, rawSceneNotes, setSceneNotes } = useHarmonyStore(
    useShallow((s) => ({
      activeSceneId: s.activeSceneId,
      projectName: s.projectName,
      rawSceneNotes: s.sceneNotes,
      setSceneNotes: s.setSceneNotes
    }))
  );

  const [scope, setScope] = useState<'scene' | 'global'>('scene');
  const [globalData, setGlobalData] = useState<SceneNotesData>(() => loadGlobalNotes());

  const sceneData = useMemo(() => normalizeSceneNotes(rawSceneNotes), [rawSceneNotes]);
  const currentData = scope === 'global' ? globalData : sceneData;

  const updateCurrentData = (updater: (prev: SceneNotesData) => SceneNotesData, markDirty = true) => {
    const next = normalizeSceneNotes(updater(currentData));
    if (scope === 'global') {
      saveGlobalNotes(next); setGlobalData(next);
    } else {
      setSceneNotes(next, markDirty);
    }
  };

  return { activeSceneId, projectName, scope, setScope, currentData, updateCurrentData };
}
