import type { useStageScene } from './useStageScene';
import type { useStageSurfaces } from './useStageSurfaces';
import { useEffect, useState } from 'react';
import { useHarmonyStore } from '../../store/useHarmonyStore';
type Inputs = {
  scene: Pick<ReturnType<typeof useStageScene>, 'activeSceneId'>;
  surfaces: Pick<ReturnType<typeof useStageSurfaces>, 'clearPlaybackCache'>;
};

export function useStudyPreview({ scene, surfaces }: Inputs) {
  const { activeSceneId } = scene;
  const { clearPlaybackCache } = surfaces;

  const study = useHarmonyStore((s) => s.study);
  const [studyScene, editStudy] = useState<string | null>(null);
  const [studyImage, setStudyImage] = useState<HTMLImageElement | null>(null);
  useEffect(() => {
    const start = () => editStudy(useHarmonyStore.getState().activeSceneId);
    window.addEventListener('celsketch:edit-study', start);
    return () => window.removeEventListener('celsketch:edit-study', start);
  }, []);
  useEffect(() => {
    setStudyImage(null);
    if (!study?.preview?.startsWith('data:image/png;base64,')) return;
    const img = new Image();
    img.onload = () => setStudyImage(img);
    img.src = study.preview;
    return () => {
      img.onload = null;
    };
  }, [study?.preview]);

  const editingStudy = studyScene !== null && studyScene === activeSceneId;
  useEffect(() => {
    editStudy(null);
  }, [activeSceneId]);
  useEffect(() => {
    clearPlaybackCache();
  }, [study, studyImage, editingStudy, clearPlaybackCache]);

  return { studyScene, editingStudy, study, studyImage, editStudy };
}
