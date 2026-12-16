import { openProject } from './utils/openProject';
import { registerRecovery } from './utils/projectSave';
import type { RecoveryEntry } from './types/harmony';
import React from 'react';
import { useHarmonyStore } from './store/useHarmonyStore';
import { decodeAudioBufferTrack } from './utils/appUtils';

export function RecoveryBanner({recoveryOffer,setRecoveries,recovering,setRecovering}:{recoveryOffer?:RecoveryEntry; setRecoveries:React.Dispatch<React.SetStateAction<RecoveryEntry[]>>; recovering:boolean;setRecovering:React.Dispatch<React.SetStateAction<boolean>>}) {
  return recoveryOffer ? (
    <div
      style={{
        position: 'fixed',
        bottom: 28,
        right: 18,
        zIndex: 9999,
        background: '#1e293b',
        border: '1px solid #3b82f6',
        borderRadius: 8,
        padding: '10px 14px',
        boxShadow: '0 10px 28px rgba(0,0,0,0.7)',
        display: 'flex',
        flexDirection: 'column',
        gap: 8,
        maxWidth: 340
      }}
    >
      <div style={{ fontSize: 12, fontWeight: 700, color: '#e0f2fe' }}>
        Backup de Auto-Save encontrado!
      </div>
      <div style={{ fontSize: 11, color: '#94a3b8' }}>
        {recoveryOffer.legacy ? "Cena recuperada" : recoveryOffer.name} · {new Date(recoveryOffer.mtimeMs).toLocaleString('pt-BR')}. Deseja restaurar?
      </div>
      <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end' }}>
        <button
          className="icon-btn"
          disabled={recovering}
          onClick={async () => {
            setRecovering(true);
            try {
              const result = await window.harmonyAPI?.clearRecovery(recoveryOffer.recoveryId);
              if (result?.ok) setRecoveries(entries => entries.slice(1));
              else alert('Não foi possível descartar o backup.');
            } finally {
              setRecovering(false);
            }
          }}
          style={{ padding: '4px 10px', fontSize: 11 }}
        >
          Descartar
        </button>
        <button
          className="icon-btn active"
          disabled={recovering}
          onClick={async () => {
            setRecovering(true);
            try {
              const payload = await window.harmonyAPI?.checkRecovery(recoveryOffer.recoveryId);
              if (!payload?.exists) throw new Error('Backup indisponível');
              const parsed = await openProject(payload);
              const loaded = useHarmonyStore.getState().loadProjectData(parsed, null);
              registerRecovery(loaded.sceneId, recoveryOffer.recoveryId);
              setRecoveries(entries => entries.slice(1));
              useHarmonyStore.setState({ isDirty: true });
              if (parsed.audioTrackPath && window.harmonyAPI?.readAudioByPath) {
                const audioRes = await window.harmonyAPI.readAudioByPath(parsed.audioTrackPath);
                if (!audioRes.canceled && audioRes.bytes && audioRes.name) {
                  const track = await decodeAudioBufferTrack(audioRes.bytes, audioRes.name, audioRes.filePath);
                  if (track) {
                    useHarmonyStore.getState().attachLoadedAudio(loaded.sceneId, track);
                  }
                }
              }

            } catch (err) {
              console.error('Failed to parse recovery:', err);
              alert('Não foi possível concluir a recuperação.');
            } finally {
              setRecovering(false);
            }
          }}
          style={{ padding: '4px 12px', fontSize: 11, fontWeight: 600 }}
        >
          Restaurar Cena
        </button>
      </div>
    </div>
  ) : null;

}
