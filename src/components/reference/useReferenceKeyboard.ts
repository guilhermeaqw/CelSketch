import { useEffect, useState, type Dispatch, type SetStateAction, type MutableRefObject } from 'react';
import { useHarmonyStore } from '../../store/useHarmonyStore';
import { matchesShortcutCombo } from '../../utils/shortcuts';
import { isTextEditingTarget } from '../../utils/appUtils';
import type { RefItem } from './types';
import type { useReferenceSelection } from './useReferenceSelection';

interface KeyboardOptions {
  isVisible: boolean;
  standalone: boolean;
  isFocused: boolean;
  isDomFocused: boolean;
  itemsRef: MutableRefObject<RefItem[]>;
  selectedIdsRef: MutableRefObject<string[]>;
  boardRef:React.RefObject<HTMLDivElement>;
  boardPanRef:MutableRefObject<{x:number;y:number}>;
  setBoardPan:(p:{x:number;y:number})=>void;
  boardZoomRef: MutableRefObject<number>;
  setBoardZoom: (zoom: number) => void;
  setSelectedIds: (ids: string[]) => void;
  setDropperMode: Dispatch<SetStateAction<boolean>>;
  cancelTool: () => void;
  deleteSelected: () => void;
  readFiles: (files: File[]) => void;
  addTextNote: (text: string) => void;
  fitAllItems: () => void;
  selection: ReturnType<typeof useReferenceSelection>;
}

export function useReferenceKeyboard({
  isVisible, standalone, isFocused, isDomFocused, itemsRef, selectedIdsRef,
  boardRef, boardPanRef, setBoardPan, boardZoomRef, setBoardZoom, setSelectedIds, setDropperMode, cancelTool,
  deleteSelected, readFiles, addTextNote, fitAllItems, selection
}: KeyboardOptions) {
  const {
    groupSelected, ungroupSelected, copySelectedItems, pasteInternalItems,
    internalClipboardRef, flipActiveOrAll, rotateSelectedBy, resetRotationSelected
  } = selection;
  const [rHeld, setRHeld] = useState(false);
  const [spaceHeld, setSpaceHeld] = useState(false);

  const [stepSignal, setStepSignal] = useState<{ id: string; delta: number; seq: number } | null>(null);
  const [togglePlaySignal, setTogglePlaySignal] = useState<{ id: string; seq: number } | null>(null);

  useEffect(() => {
    const onWinBlur = () => {
      setRHeld(false);
      setSpaceHeld(false);
    };
    window.addEventListener('blur', onWinBlur);
    return () => window.removeEventListener('blur', onWinBlur);
  }, []);

  useEffect(() => {
    if (!isVisible) return;
    const onPaste = (e: ClipboardEvent) => {
      if (isTextEditingTarget(e.target)||document.querySelector('[data-board-preview][open]')) return;
      if (!standalone && !isFocused && itemsRef.current.length > 0) return;
      const cbItems = e.clipboardData?.items;
      const mediaFiles: File[] = [];
      if (cbItems) {
        for (const it of Array.from(cbItems)) {
          if (it.type.startsWith('image/') || it.type.startsWith('video/')) {
            const f = it.getAsFile();
            if (f) mediaFiles.push(f);
          }
        }
      }
      if (mediaFiles.length > 0) {
        e.preventDefault();
        e.stopPropagation();
        readFiles(mediaFiles);
        return;
      }
      if (isFocused && internalClipboardRef.current && internalClipboardRef.current.items.length > 0) {
        e.preventDefault();
        e.stopPropagation();
        pasteInternalItems();
        return;
      }
      const plainText = e.clipboardData?.getData('text/plain')?.trim();
      if (plainText && (standalone || isDomFocused)) {
        e.preventDefault();
        e.stopPropagation();
        addTextNote(plainText);
      }
    };
    window.addEventListener('paste', onPaste, { capture: true });
    return () => window.removeEventListener('paste', onPaste, { capture: true });
  }, [isVisible, standalone, isFocused, isDomFocused, readFiles, pasteInternalItems, addTextNote, itemsRef, internalClipboardRef]);

  useEffect(() => {
    if (!isVisible || (!standalone && !isFocused)) {
      setRHeld(false);
      setSpaceHeld(false);
      return;
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (isTextEditingTarget(e.target)||document.querySelector('[data-board-preview][open]')) return;
      if (standalone && matchesShortcutCombo(e, useHarmonyStore.getState().customShortcuts.toggle_ref)) {
        e.preventDefault();
        if (!e.repeat) void window.harmonyAPI?.refClosePopout?.();
        return;
      }
      // Require focus (or standalone) BEFORE handling board shortcuts so passing cursor over Ref never hijacks canvas H/F1/Shift+R!
      if (!standalone && !isDomFocused) return;
      if (e.key === 'Escape') { cancelTool(); return; }
      const ctrl = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();

      // CelSketch-matching F1 -> Flip Horizontal (also H as PureRef alias!)
      if (!ctrl && !e.altKey && (e.key === 'F1' || key === 'h')) {
        if (itemsRef.current.length > 0) {
          e.preventDefault();
          e.stopPropagation();
          flipActiveOrAll();
        }
        return;
      }

      // CelSketch-matching R + Drag -> Free Rotate selected item(s); Shift+R -> Reset Rotation to 0°!
      if (!ctrl && !e.altKey && key === 'r') {
        if (e.shiftKey) {
          e.preventDefault();
          e.stopPropagation();
          resetRotationSelected();
          return;
        }
        e.preventDefault();
        e.stopPropagation();
        setRHeld(true);
        return;
      }

      if (!ctrl && !e.altKey && e.code === 'BracketLeft') {
        e.preventDefault();
        e.stopPropagation();
        rotateSelectedBy(-15);
        return;
      }
      if (!ctrl && !e.altKey && e.code === 'BracketRight') {
        e.preventDefault();
        e.stopPropagation();
        rotateSelectedBy(15);
        return;
      }
      if (!ctrl && !e.altKey && key === 'i') {
        e.preventDefault();
        e.stopPropagation();
        setDropperMode((d) => !d);
        return;
      }
      if (!ctrl && !e.altKey && (key === '5' || key === 'f')) {
        e.preventDefault();
        e.stopPropagation();
        fitAllItems();
        return;
      }
      if (!ctrl && !e.altKey && ['+','=','-'].includes(e.key)) {
        e.preventDefault();
        e.stopPropagation();
        const current=boardZoomRef.current;
        const nextZ = Math.max(.01,Math.min(12,current*(e.key==='-'?1/1.15:1.15)));
        const x=(boardRef.current?.clientWidth??0)/2,y=(boardRef.current?.clientHeight??0)/2;
        const p=boardPanRef.current;
        const pan={x:x+(p.x-x)*nextZ/current,y:y+(p.y-y)*nextZ/current};
        boardPanRef.current=pan;
        setBoardPan(pan);
        boardZoomRef.current = nextZ;
        setBoardZoom(nextZ);
        return;
      }
      if (!ctrl && !e.altKey && e.key === ' ') {
        e.preventDefault();
        e.stopPropagation();
        if (!e.repeat) {
          setSpaceHeld(true);
          if (selectedIdsRef.current.length === 1) {
            const active = itemsRef.current.find((it) => it.id === selectedIdsRef.current[0]);
            if (active && (active.kind === 'gif' || active.kind === 'video')) {
              setTogglePlaySignal({ id: active.id, seq: Date.now() });
            }
          }
        }
        return;
      }

      if (ctrl && key === 'c' && selectedIdsRef.current.length > 0) {
        e.preventDefault();
        e.stopPropagation();
        copySelectedItems();
        return;
      }
      if (ctrl && key === 'g') {
        e.preventDefault();
        e.stopPropagation();
        if (e.shiftKey) ungroupSelected();
        else groupSelected();
        return;
      }
      if (ctrl && key === 'a') {
        e.preventDefault();
        e.stopPropagation();
        setSelectedIds(itemsRef.current.map((it) => it.id));
        return;
      }
      if ((e.key === 'Delete' || e.key === 'Backspace') && selectedIdsRef.current.length > 0) {
        e.preventDefault();
        e.stopPropagation();
        deleteSelected();
        return;
      }
      if (!ctrl && (e.key === ',' || e.key === '.') && selectedIdsRef.current.length === 1) {
        const active = itemsRef.current.find((it) => it.id === selectedIdsRef.current[0]);
        if (active && (active.kind === 'gif' || active.kind === 'video')) {
          e.preventDefault();
          e.stopPropagation();
          setStepSignal({ id: active.id, delta: e.key === ',' ? -1 : 1, seq: Date.now() });
        }
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() === 'r') setRHeld(false);
      if (e.key === ' ') setSpaceHeld(false);
    };
    window.addEventListener('keydown', onKeyDown, { capture: true });
    window.addEventListener('keyup', onKeyUp, { capture: true });
    return () => {
      window.removeEventListener('keydown', onKeyDown, { capture: true });
      window.removeEventListener('keyup', onKeyUp, { capture: true });
    };
  }, [
    isVisible,
    standalone,
    isFocused,
    isDomFocused,
    copySelectedItems,
    groupSelected,
    ungroupSelected,
    fitAllItems,
    flipActiveOrAll,
    rotateSelectedBy,
    resetRotationSelected, cancelTool, deleteSelected, itemsRef, selectedIdsRef,
    boardZoomRef, setBoardZoom, setSelectedIds, setDropperMode
  ]);

  return { rHeld, spaceHeld, stepSignal, togglePlaySignal };
}
