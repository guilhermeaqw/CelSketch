import { createImageProjects } from './components/projectImageDrop';
import { openProject } from './utils/openProject';
import { recordingDefault } from './store/recordings';
import type { RecoveryEntry } from './types/harmony';
import type { LibraryAction } from '../electron/libraryAction';
import { useStudio } from './store/illustration';
import React, { useEffect } from 'react';
import { useLayoutStore } from './store/panelLayout';
import { useHarmonyStore } from './store/useHarmonyStore';
import { decodeAudioBufferTrack } from './utils/appUtils';

export function useEditorLaunch(startupStarted:React.MutableRefObject<boolean>,setStartingFromLibrary:(value:boolean)=>void,setRecoveries:(entries:RecoveryEntry[])=>void) {
  // Open project helper (handles Explorer double-click + saved audio reload)
  const openProjectPathDirectly = async (filePath: string) => {
    if (!window.harmonyAPI) return;
    try {
      const res = await window.harmonyAPI.openProjectByPath(filePath);
      if (res.error) throw new Error(res.error);
      if (res.canceled || (!res.content && !res.bytes) || !res.filePath) return;
      const parsed = await openProject(res);
      const st = useHarmonyStore.getState();
      const loaded = st.loadProjectData(parsed, res.filePath);
      if (!loaded.wasAlreadyOpen && parsed.audioTrackPath && window.harmonyAPI.readAudioByPath) {
        const audioRes = await window.harmonyAPI.readAudioByPath(parsed.audioTrackPath);
        if (!audioRes.canceled && audioRes.bytes && audioRes.name) {
          const track = await decodeAudioBufferTrack(audioRes.bytes, audioRes.name, audioRes.filePath);
          if (track) {
            useHarmonyStore.getState().attachLoadedAudio(loaded.sceneId, track);
          }
        }
      }
      try {
        const raw = localStorage.getItem('celsketch_recent_projects');
        const list: string[] = raw ? JSON.parse(raw) : [];
        const updated = [res.filePath, ...list.filter((p) => p !== res.filePath)].slice(0, 12);
        localStorage.setItem('celsketch_recent_projects', JSON.stringify(updated));
      } catch {
        // ignore
      }
    } catch (err) {
      console.error('Failed to open project file:', err);
      window.alert('Não foi possível abrir o projeto. Confira se o arquivo ainda está disponível.');
    }
  };

  // Startup: handle OS file association launch + second-instance + crash recovery check
  useEffect(() => {
    let active = true;
    const api = window.harmonyAPI;
    if (!api) {setStartingFromLibrary(false);return}

    const performAction = (action: LibraryAction|null) => {
      const state = useHarmonyStore.getState();
      if (action && typeof action === 'object') {
        if (action.imageDataUrl) return createImageProjects(action);
        if (action.workspace === 'animation' || action.workspace === 'illustration') {
          if (useStudio.getState().workspace !== action.workspace) useLayoutStore.getState().select(action.workspace);
        }
        state.createNewScene(action.name, action.width, action.height, action.fps, action.frames,action.infiniteCanvas,action.dpi);
        if(recordingDefault()) useHarmonyStore.setState({timelapseRecording:true});
      }
      if (action === 'new') state.setNewProjectModalOpen(true);
      if (action === 'warmup') state.createWarmupScene();
    };
    const unsubAction = api.onLibraryAction?.(performAction);
    // Both IPC requests consume a one-shot value. Keep the internal welcome
    // screen unmounted until the OS/launcher file has actually opened.
    if(!startupStarted.current){
      startupStarted.current=true;
      void Promise.allSettled([
        api.takeLibraryAction?.().then(performAction),
        api.getLaunchFile?.().then(file=>file?openProjectPathDirectly(file):undefined)
      ]).finally(()=>setStartingFromLibrary(false));
    }

    const unsubOpen = api.onOpenExternalFile?.((fp) => {
      if (fp) openProjectPathDirectly(fp);
    });

    api.listRecoveries?.().then(entries => {
      if (active) setRecoveries(entries);
    }).catch(console.error);

    return () => {
      active = false;
      unsubOpen?.();
      unsubAction?.();
    };
  }, []);
}
