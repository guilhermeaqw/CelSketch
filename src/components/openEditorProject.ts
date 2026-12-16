import {openProject} from '../utils/openProject';
import { decodeAudioBufferTrack } from '../utils/appUtils';
import { useHarmonyStore, type HarmonyState } from '../store/useHarmonyStore';

async function restoreProjectAudio(sceneId: string, wasAlreadyOpen: boolean, audioTrackPath?: string | null) {
  if (wasAlreadyOpen || !audioTrackPath || !window.harmonyAPI?.readAudioByPath) return;
  const audioRes = await window.harmonyAPI.readAudioByPath(audioTrackPath);
  if (!audioRes.canceled && audioRes.bytes && audioRes.name) {
    const track = await decodeAudioBufferTrack(audioRes.bytes, audioRes.name, audioRes.filePath);
    if (track) {
      useHarmonyStore.getState().attachLoadedAudio(sceneId, track);
    }
  }
}

type ProjectResponse = Awaited<ReturnType<NonNullable<Window['harmonyAPI']>['openProject']>>;

export async function openEditorProject(
  response: ProjectResponse,
  path: string | null,
  loadProjectData: HarmonyState['loadProjectData'],
  onLoaded: () => void,
  errorContext: string
) {
  if (response.canceled || (!response.content && !response.bytes)) return;
  try {
    const parsed = await openProject(response);
    const loaded = loadProjectData(parsed, path);
    onLoaded();
    await restoreProjectAudio(loaded.sceneId, loaded.wasAlreadyOpen, parsed.audioTrackPath);
  } catch (err) {
    console.error(errorContext, err);
    window.alert('Arquivo de projeto inválido ou corrompido.');
  }
}
