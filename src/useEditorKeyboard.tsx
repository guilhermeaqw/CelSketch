import { openProject } from './utils/openProject';
import { copyLayer, pasteLayer } from './components/editorClipboard';
import { switchBrush } from './store/useHarmonyStore';
import { useStudio } from './store/illustration';
import React, { useEffect } from 'react';
import { captureMixerSample } from './components/editorSearch';
import { useLayoutStore } from './store/panelLayout';
import { useHarmonyStore } from './store/useHarmonyStore';
import { hasAnyBlockingModal } from './store/storeHelpers';
import { matchesShortcutCombo } from './utils/shortcuts';
import { isHistoryShortcut, isTextEditingTarget, decodeAudioBufferTrack } from './utils/appUtils';
import { saveProject } from './utils/projectSave';
import { type WheelOrigin } from './components/ToolWheel';

export function useEditorKeyboard(pointer: React.RefObject<{x:number;y:number}>, workspace:ReturnType<typeof useStudio.getState>["workspace"],focused:boolean,warmup:boolean,setFocused:React.Dispatch<React.SetStateAction<boolean>>,setWheelOrigin:React.Dispatch<React.SetStateAction<WheelOrigin|null>>,closeConfirmOpenRef:React.MutableRefObject<boolean>,savingRef:React.MutableRefObject<boolean>){
  useEffect(() => {
    const onKeyDown = async (e: KeyboardEvent) => {
      if(document.querySelector('dialog.rec-studio[open]')) return;
      const s = useHarmonyStore.getState();
      if (s.showWelcome || hasAnyBlockingModal(s) || closeConfirmOpenRef.current) {
        return;
      }
      const history = isHistoryShortcut(e);
      if (isTextEditingTarget(e.target) && !(history && e.target instanceof HTMLSelectElement)) return;
      if (matchesShortcutCombo(e,s.customShortcuts.tool_wheel)) {
        e.preventDefault();
        if (!e.repeat) setWheelOrigin({
          ...(pointer.current ?? { x:window.innerWidth/2, y:window.innerHeight/2 }),
          heldKey: { code:e.code, key:e.key.toLowerCase(), cursor:()=>pointer.current }
        });
        return;
      }

      if (e.ctrlKey || e.metaKey) {
        const k = e.key.toLowerCase();
        let handledCtrl = true;
        if (history) {
          if (e.defaultPrevented) return;
          e.preventDefault();
          if (e.shiftKey) s.redo();
          else s.undo();
        } else if (k === 'y') {
          if (e.repeat) return;
          e.preventDefault();
          s.toggleGrayscaleMode();
        } else if (k === 'u') {
          if (e.repeat) return;
          e.preventDefault();
          s.setHsvModalOpen(true);
        } else if (k === 'l') {
          if (e.repeat) return;
          e.preventDefault();
          s.setLevelsModalOpen(true);
        } else if (k === 'b' && e.shiftKey) {
          if (e.repeat) return;
          e.preventDefault();
          s.setBlurModalOpen(true);
        } else if (k === 'i' && e.shiftKey) {
          if (e.repeat) return;
          e.preventDefault();
          s.requestInvertSelection();
        } else if (k === 'n') {
          if (e.repeat) return;
          e.preventDefault();
          s.setNewProjectModalOpen(true);
        } else if (k === 'r') {
          if (e.repeat) return;
          e.preventDefault();
          s.addLayer();
        } else if (k === 'e' && !e.shiftKey && !e.altKey) {
          if (e.repeat) return;
          e.preventDefault();
          const selDrawing = s.layers.filter(
            (l) => s.selectedLayerIds.includes(l.id) && l.type === 'drawing' && !l.locked
          );
          if (selDrawing.length >= 2) {
            s.mergeSelectedLayers();
          } else {
            s.mergeLayerDown(s.activeLayerId);
          }
        } else if (k === 'g' && e.altKey) {
          if (e.repeat) return;
          e.preventDefault();
          s.toggleLayerClippingMask(s.activeLayerId);
        } else if (k === 'o') {
          if (e.repeat) return;
          e.preventDefault();
          if (!window.harmonyAPI) return;
          try {
            const res = await window.harmonyAPI.openProject();
            if (!res.canceled && (res.content || res.bytes) && res.filePath) {
              const parsed = await openProject(res);
              const loaded = useHarmonyStore.getState().loadProjectData(parsed, res.filePath);
              try {
                const raw = localStorage.getItem('celsketch_recent_projects');
                const list: string[] = raw ? JSON.parse(raw) : [];
                const updated = [res.filePath, ...list.filter((p) => p !== res.filePath)].slice(0, 12);
                localStorage.setItem('celsketch_recent_projects', JSON.stringify(updated));
              } catch {
                // ignore storage errors
              }
              if (!loaded.wasAlreadyOpen && parsed.audioTrackPath && window.harmonyAPI.readAudioByPath) {
                const audioRes = await window.harmonyAPI.readAudioByPath(parsed.audioTrackPath);
                if (!audioRes.canceled && audioRes.bytes && audioRes.name) {
                  const track = await decodeAudioBufferTrack(audioRes.bytes, audioRes.name, audioRes.filePath);
                  if (track) {
                    useHarmonyStore.getState().attachLoadedAudio(loaded.sceneId, track);
                  }
                }
              }
            }
          } catch (err) {
            console.error('Open failed:', err);
          }
        } else if (k === 'c') {
          e.preventDefault();
          copyLayer();
        } else if (k === 'v') {
          // Let ReferenceWindow receive native clipboard image paste when focused/hovered!
          const targetEl = e.target instanceof HTMLElement ? e.target : null;
          const insideRef = Boolean(targetEl?.closest('[data-ref-window]'));
          const refHovered = Boolean(document.querySelector('[data-ref-window="active"]'));
          if (insideRef || refHovered) return;
          e.preventDefault();
          try { await pasteLayer(); } catch { window.alert('Não foi possível colar a imagem.'); }
        } else if (k === '=' || k === '+') {
          e.preventDefault();
          s.setZoom(s.zoom * 1.15);
        } else if (k === '-') {
          e.preventDefault();
          s.setZoom(s.zoom * 0.85);
        } else if (k === '0') {
          e.preventDefault();
          s.resetView();
        } else if (k === 's') {
          if (e.repeat || savingRef.current) return;
          e.preventDefault();
          if (!window.harmonyAPI) return;
          savingRef.current = true;
          try {
            const result = await saveProject(e.shiftKey ? 'saveAs' : 'save');
            if (result.status === 'error') window.alert('Erro ao salvar projeto: ' + result.error);
          } catch (err) {
            console.error('Save failed:', err);
          } finally {
            savingRef.current = false;
          }
        } else {
          handledCtrl = false;
        }
        if (handledCtrl) return;
      }

      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        if (e.defaultPrevented || e.target instanceof HTMLInputElement) return;
        const forward = e.key === 'ArrowRight';
        if (warmup) {
          e.preventDefault();
          s.setCurrentFrame(s.currentFrame + (forward ? 1 : -1));
        } else if (!focused && !useLayoutStore.getState()[workspace].hidden.includes('timeline')) {
          e.preventDefault();
          if (e.altKey) forward ? s.jumpToNextDrawing() : s.jumpToPrevDrawing();
          else forward ? s.nextFrame() : s.prevFrame();
        }
        return;
      }

      // Customizable shortcuts (Settings -> Atalhos)
      const sc = s.customShortcuts;
      if (matchesShortcutCombo(e, sc.mixer_sample)) {
        if (e.defaultPrevented || e.isComposing || document.querySelector('dialog[open],[aria-modal="true"],[role="dialog"]')) return;
        e.preventDefault();
        if (!e.repeat) captureMixerSample();
        return;
      }
      if (matchesShortcutCombo(e, sc.drawing_focus)) {
        e.preventDefault();
        if (!e.repeat) setFocused(value => !value);
        return;
      }
      if (matchesShortcutCombo(e, sc.brush_size_inc)) {
        e.preventDefault();
        if (s.activeTool === 'eraser') s.setEraserSize(s.eraserSize + (s.eraserSize >= 20 ? 4 : 2));
        else if (s.activeTool === 'liquify') s.setLiquifySize(s.liquifySize + 10);
        else s.setBrushSize(s.brushSize + (s.brushSize >= 20 ? 4 : 2));
        return;
      }
      if (matchesShortcutCombo(e, sc.brush_size_dec)) {
        e.preventDefault();
        if (s.activeTool === 'eraser') s.setEraserSize(s.eraserSize - (s.eraserSize > 20 ? 4 : 2));
        else if (s.activeTool === 'liquify') s.setLiquifySize(s.liquifySize - 10);
        else s.setBrushSize(s.brushSize - (s.brushSize > 20 ? 4 : 2));
        return;
      }
      if (matchesShortcutCombo(e, sc.toggle_play)) {
        if (!e.repeat) {
          e.preventDefault();
          s.togglePlay();
        }
        return;
      }
      if (matchesShortcutCombo(e, sc.toggle_onion)) {
        if (!e.repeat) {
          e.preventDefault();
          s.toggleOnionSkin();
        }
        return;
      }
      if (matchesShortcutCombo(e, sc.toggle_light_table)) {
        if (!e.repeat) {
          e.preventDefault();
          s.toggleLightTable();
        }
        return;
      }
      if (matchesShortcutCombo(e, sc.toggle_ref)) {
        if (!e.repeat) {
          e.preventDefault();
          s.toggleReferenceWindow();
        }
        return;
      }
      if (matchesShortcutCombo(e, sc.toggle_notes)) {
        if (!e.repeat) {
          e.preventDefault();
          s.toggleNotesPanel();
        }
        return;
      }
      if (matchesShortcutCombo(e, sc.flip_x)) {
        if (!e.repeat) {
          e.preventDefault();
          s.toggleFlipX();
        }
        return;
      }
      if (matchesShortcutCombo(e, sc.reset_view)) {
        e.preventDefault();
        s.resetView();
        return;
      }
      if (matchesShortcutCombo(e, sc.swap_colors)) {
        if (!e.repeat) s.swapColors();
        return;
      }
      if (matchesShortcutCombo(e, sc.crop_mode)) {
        if (!e.repeat) s.setCropMode(!s.cropMode);
        return;
      }
      if (matchesShortcutCombo(e, sc.tool_brush)) { switchBrush(false); return; }
      if (matchesShortcutCombo(e, sc.tool_smudge)) { switchBrush(true); return; }
      if (matchesShortcutCombo(e, sc.tool_eraser)) { s.setTool('eraser'); return; }
      if (matchesShortcutCombo(e, sc.tool_pencil)) { s.setTool('pencil'); return; }
      if (matchesShortcutCombo(e, sc.tool_paint)) { s.setTool('paint'); return; }
      if (matchesShortcutCombo(e, sc.tool_enclosefill)) { s.setTool('enclosefill'); return; }
      if (matchesShortcutCombo(e, sc.tool_gradient)) { s.setTool('gradient'); return; }
      if (matchesShortcutCombo(e, sc.tool_lasso)) { s.setTool('lasso'); return; }
      if (matchesShortcutCombo(e,sc.magic_stroke)) { if(!e.repeat) window.dispatchEvent(new Event('celsketch:magic-stroke')); return; }
      if (matchesShortcutCombo(e,sc.symmetry_guide)) { if(!e.repeat) s.toggleSymmetry(); return; }
      if (matchesShortcutCombo(e,sc.perspective_guide)) { if(!e.repeat) s.setPerspectiveMode(((s.perspectiveMode+1)%5) as typeof s.perspectiveMode); return; }
      if (matchesShortcutCombo(e, sc.tool_magicwand)) { s.setTool('magicwand'); return; }
      if (matchesShortcutCombo(e, sc.tool_liquify)) { s.setTool('liquify'); return; }
      if (matchesShortcutCombo(e, sc.tool_line)) { s.setTool('line'); return; }
      if (matchesShortcutCombo(e, sc.tool_rectangle)) { s.activateShapeGroup(false); return; }
      if (matchesShortcutCombo(e, sc.tool_ellipse)) { s.setTool('ellipse'); return; }
      if (matchesShortcutCombo(e, sc.tool_text)) { s.setTool('text'); return; }
      if (matchesShortcutCombo(e, sc.tool_eyedropper)) { s.setTool('eyedropper'); return; }
      if (matchesShortcutCombo(e, sc.tool_hand)) { s.setTool('hand'); return; }
      if (matchesShortcutCombo(e, sc.tool_zoom)) { s.setTool('zoom'); return; }

      const lower = e.key.toLowerCase();
      // Special Alt+G shortcut for Polygonal Lasso Fill; ignore other Alt+key combos so menu/Alt-picker never triggers tools!
      if (e.altKey) {
        if (lower === 'g') {
          e.preventDefault();
          s.setTool('polylassofill');
        }
        return;
      }

      switch (lower) {
        case 'q': if (e.shiftKey) s.setTool('polylasso'); break;
        case 'm': s.activateSelectionGroup(e.shiftKey); break;
        case 'g': if (e.shiftKey) s.setTool('lassofill'); break;
        case 'u': if (e.shiftKey) s.activateShapeGroup(true); break;
        case ',':
        case '<':
        case '.':
        case '>': {
          if (e.defaultPrevented || e.isComposing || e.ctrlKey || e.metaKey) return;
          if (!warmup && workspace !== 'animation') return;
          e.preventDefault();
          const forward = lower === '.' || lower === '>';
          if (warmup) s.setCurrentFrame(s.currentFrame + (forward ? 1 : -1));
          else if (forward) s.nextFrame();
          else s.prevFrame();
          return;
        }
        case 'f5':
          e.preventDefault();
          if (e.shiftKey) s.reduceExposureShiftF5();
          else s.extendExposureF5();
          break;
        case 'f6':
          e.preventDefault();
          s.duplicateFrameToNext();
          break;
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [workspace, focused, warmup]);

}
