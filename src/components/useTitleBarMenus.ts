import { useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { useHarmonyStore } from '../store/useHarmonyStore';

export function useTitleBarMenus(
  actionsHost: HTMLDivElement | null, commandsBlocked: boolean, referenceWindowOpen: boolean
) {
  const { toggleReferenceWindow } = useHarmonyStore.getState();
  const [openMenu, setOpenMenu] = useState<string | null>(null);
  const [openPopover, setOpenPopover] = useState<{ kind: 'rec'; left: number; top: number } | null>(null);
  const layoutRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const referenceButton = useRef<HTMLButtonElement>(null);
  const restoreButton = useRef<HTMLButtonElement>(null);
  const recordingButton=useRef<HTMLButtonElement>(null);
  const [refMenu,setRefMenu]=useState<{left:number;top:number;focus:boolean}|null>(null);
  const refDelay=useRef<number>();
  function hideRefs(){
    clearTimeout(refDelay.current);
    setRefMenu(null);
  }
  function leaveRefs(){
    clearTimeout(refDelay.current);
    refDelay.current=window.setTimeout(()=>{
      if (!document.activeElement?.closest('.scene-reference-options')) setRefMenu(null);
    },180);
  }
  function revealRefs(button:HTMLButtonElement,delay:number){
    if (commandsBlocked) return;
    clearTimeout(refDelay.current);
    if (!delay && restoreButton.current) {
      restoreButton.current.focus();
      return;
    }
    const rect=button.getBoundingClientRect();
    refDelay.current=window.setTimeout(()=>{
      setOpenMenu(null);
      setOpenPopover(null);
      setRefMenu({left:Math.max(8,Math.min(rect.right-184,window.innerWidth-192)),top:rect.bottom+4,focus:delay===0});
    },delay);
  }

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if(!target?.closest('[data-ref-btn],.scene-reference-options')) hideRefs();
      if (menuRef.current && target && !menuRef.current.contains(target) && !layoutRef.current?.contains(target)) {
        setOpenMenu(null);
      }
      if (
        target &&
        !target.closest('[data-tb-popover]') &&
        !target.closest('.scene-actions, .scene-reference-options')
      ) {
        setOpenPopover(null);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        hideRefs();
        setOpenMenu(null);
        setOpenPopover(null);
      }
    };
    window.addEventListener('mousedown', handleClickOutside);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('mousedown', handleClickOutside);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  useEffect(() => {
    const dismiss = () => { hideRefs(); setOpenPopover(null); };
    if (!actionsHost || commandsBlocked) dismiss();
    window.addEventListener('resize',dismiss);
    return () => { clearTimeout(refDelay.current); window.removeEventListener('resize',dismiss); };
  }, [actionsHost, commandsBlocked]);

  const toggleRecordingMenu = () => {
    hideRefs();
    const rect = recordingButton.current?.getBoundingClientRect();
    if (!rect) return;
    setOpenMenu(null);
    setOpenPopover(current => current ? null : {
      kind: 'rec', left: Math.max(8, Math.min(rect.right - 250, window.innerWidth - 260)), top: rect.bottom + 5
    });
  };

  const referenceAction = async (restore: boolean) => {
    hideRefs();
    const api = window.harmonyAPI;
    if (referenceWindowOpen || !api?.refOpenPopout) {
      // The embedded board starts centered on mount.
      if (restore && referenceWindowOpen) flushSync(() => toggleReferenceWindow());
      if (restore || referenceWindowOpen) toggleReferenceWindow();
      return;
    }
    try {
      const result = restore ? await api.refOpenPopout() : await api.refClosePopout?.();
      if (result?.ok) return;
    } catch {
      // A disconnected editor may no longer have a reference window.
    }
    window.alert(restore ? 'Não foi possível restaurar a janela de referências.' : 'Não foi possível fechar a janela de referências.');
  };

  return {
    openMenu, setOpenMenu, openPopover, setOpenPopover, menuRef, layoutRef,
    referenceButton, restoreButton, recordingButton, refMenu, refDelay,
    hideRefs, revealRefs, leaveRefs, toggleRecordingMenu, referenceAction
  };
}
