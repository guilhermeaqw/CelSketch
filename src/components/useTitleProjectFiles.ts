import { useEffect, useRef, useState } from 'react';
import { useHarmonyStore } from '../store/useHarmonyStore';
import { parseExternalArtwork } from '../utils/importer';
import { decodeAudioBufferTrack } from '../utils/appUtils';
import { loadRecentPaths, saveProject, saveRecentPath } from '../utils/projectSave';
import { openEditorProject } from './openEditorProject';

export function useTitleProjectFiles(openMenu: string | null, closeMenu: () => void) {
  const { setAudioTrack, loadProjectData, importArtworkLayersBatch } = useHarmonyStore.getState();
  const [recentProjects, setRecentProjects] = useState<string[]>(() => loadRecentPaths());
  const [showRecents, setShowRecents] = useState(false);
  const savingRef = useRef(false);

  // Refresh Recent Projects whenever File menu opens so Ctrl+S / Ctrl+O / Explorer opens show up immediately
  useEffect(() => {
    if (openMenu === 'file') {
      setRecentProjects(loadRecentPaths());
    }
  }, [openMenu]);

  const handleSave = async (mode: 'save' | 'saveAs' | 'copy') => {
    closeMenu();
    if (!window.harmonyAPI || savingRef.current) return;
    savingRef.current = true;
    try {
      const result = await saveProject(mode);
      if (result.status === 'error') window.alert('Erro ao salvar: ' + result.error);
      if (result.status === 'saved' && result.recentPaths) setRecentProjects(result.recentPaths);
    } catch (err) {
      console.error(mode === 'saveAs' ? 'Save As failed:' : 'Save failed:', err);
      window.alert('Falha ao salvar o arquivo.');
    } finally {
      savingRef.current = false;
    }
  };

  const handleOpen = async () => {
    closeMenu();
    if (!window.harmonyAPI) return;
    const res = await window.harmonyAPI.openProject();
    if (res.error) {
      window.alert(`Erro ao abrir projeto: ${res.error}`);
      return;
    }
    await openEditorProject(res, res.filePath || null, loadProjectData, () => {
      if (res.filePath) setRecentProjects(saveRecentPath(res.filePath));
    }, 'Failed to parse project file');
  };

  const handleOpenRecent = async (filePath: string) => {
    closeMenu();
    if (!window.harmonyAPI) return;
    const res = await window.harmonyAPI.openProjectByPath(filePath);
    if (res.error) {
      window.alert(`Não foi possível abrir o arquivo:\n${res.error}`);
      return;
    }
    await openEditorProject(res, filePath, loadProjectData, () => {
      setRecentProjects(saveRecentPath(filePath));
      setShowRecents(false);
    }, 'Failed to parse recent project');
  };

  const handleImportAudio = async () => {
    closeMenu();
    if (!window.harmonyAPI) return;
    const res = await window.harmonyAPI.importAudio();
    if (!res.canceled && res.bytes && res.name) {
      const track = await decodeAudioBufferTrack(res.bytes, res.name, res.filePath);
      if (track) {
        setAudioTrack(track);
      } else {
        window.alert('Não foi possível decodificar o arquivo de áudio selecionado.');
      }
    }
  };

  const handleImportArtwork = async () => {
    closeMenu();
    if (!window.harmonyAPI) return;
    const res = await window.harmonyAPI.importExternal();
    if (!res.canceled && res.bytes && res.ext && res.filePath) {
      const fileName = res.filePath.split(/[\\/]/).pop() || 'Imported';
      try {
        const items = await parseExternalArtwork(fileName, res.ext, res.bytes);
        if (items.length === 0) {
          window.alert('Nenhuma camada/imagem encontrada nesse arquivo.');
          return;
        }
        importArtworkLayersBatch(items);
      } catch (err: any) {
        console.error('Failed to import external artwork', err);
        window.alert(`Erro ao importar arquivo: ${err?.message || 'formato não suportado'}`);
      }
    }
  };

  return {
    recentProjects, showRecents, setShowRecents, handleSave, handleOpen,
    handleOpenRecent, handleImportAudio, handleImportArtwork
  };
}
