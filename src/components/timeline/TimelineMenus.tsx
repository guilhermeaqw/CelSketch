import { useEffect, useRef, useState } from 'react';
import { SlidersHorizontal } from 'lucide-react';
import { LayerAdjustments } from '../LayerAdjustments';
import { resolveEffectiveStrokes } from '../../store/storeHelpers';
import { useHarmonyStore } from '../../store/useHarmonyStore';
import type { DrawingLayer } from '../../types/harmony';
import type { useTimelineSelection } from './useTimelineSelection';
import { stopTimelineActivation } from './timelineKeyboard';

export function useTimelineMenus() {
  const [frameMenu, setFrameMenu] = useState<{ x: number; y: number; layerId: string; frame: number } | null>(null);
  const [adjustId, setAdjustId] = useState<string | null>(null);
  function createAdjustment() {
    const id = useHarmonyStore.getState().addAdjustmentLayer();
    if (id) setAdjustId(id);
  }
  const [layerMenu, setLayerMenu] = useState<{ x: number; y: number; layerId: string } | null>(null);
  const frameMenuRef = useRef<HTMLDivElement>(null);
  const layerMenuRef = useRef<HTMLDivElement>(null);

  // Close right-click frame menu on click-outside or Escape
  useEffect(() => {
    if (!frameMenu) return;
    const onDown = (e: PointerEvent) => {
      if (frameMenuRef.current && !frameMenuRef.current.contains(e.target as Node)) {
        setFrameMenu(null);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setFrameMenu(null);
    };
    window.addEventListener('pointerdown', onDown, { capture: true });
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('pointerdown', onDown, { capture: true });
      window.removeEventListener('keydown', onKey);
    };
  }, [frameMenu]);

  useEffect(() => {
    const onDocPointerDown = (e: PointerEvent) => {
      if (layerMenuRef.current && !layerMenuRef.current.contains(e.target as Node)) {
        setLayerMenu(null);
      }
    };
    const onDocKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLayerMenu(null);
    };
    window.addEventListener('pointerdown', onDocPointerDown);
    window.addEventListener('keydown', onDocKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onDocPointerDown);
      window.removeEventListener('keydown', onDocKeyDown);
    };
  }, []);
  return { frameMenu, setFrameMenu, frameMenuRef, layerMenu, setLayerMenu, layerMenuRef,
    adjustId, setAdjustId, createAdjustment };
}

interface MenuProps {
  menus: ReturnType<typeof useTimelineMenus>;
  selection: ReturnType<typeof useTimelineSelection>;
  layers: DrawingLayer[];
  selectedLayerIds: string[];
  totalFrames: number;
}

export function TimelineMenus({ menus, selection, layers, selectedLayerIds, totalFrames }: MenuProps) {
  const { frameMenu, setFrameMenu, frameMenuRef, layerMenu, setLayerMenu, layerMenuRef,
    adjustId, setAdjustId, createAdjustment } = menus;
  const { selRange, setSelRange } = selection;
  const {
    copyCurrentFrame, pasteToCurrentFrame, insertFrameAfterCurrent, duplicateFrameToNext,
    moveFrameRange, reverseFrameRange, deleteFrameRange, setFrameTag, substituteCel,
    clearCurrentFrame, reduceExposureShiftF5, mergeSelectedLayers, mergeLayerDown,
    toggleLayerClippingMask, toggleLayerAlphaLock, setActiveLayer, addLayer, duplicateLayer,
    deleteSelectedLayers
  } = useHarmonyStore.getState();
  // Existing drawn frames on the menu layer (for Drawing Substitution)
  const menuLayer = frameMenu ? layers.find((l) => l.id === frameMenu.layerId) : null;
  const canSplit = frameMenu && menuLayer?.type === 'drawing' && !menuLayer.locked &&
    menuLayer.frames[frameMenu.frame] === undefined && resolveEffectiveStrokes(menuLayer, frameMenu.frame).length > 0;
  const availableCels = menuLayer
    ? Object.entries(menuLayer.frames)
        .filter(([, strokes]) => strokes && strokes.length > 0)
        .map(([k]) => Number(k))
        .sort((a, b) => a - b)
    : [];

  return (
    <>
      {/* Pro Frame Right-Click Context Menu */}
      {frameMenu && (
        <div
          ref={frameMenuRef}
          className="dropdown-menu"
          style={{
            position: 'fixed',
            left: Math.min(frameMenu.x, window.innerWidth - 220),
            top: Math.min(frameMenu.y, window.innerHeight - 320),
            zIndex: 1200,
            minWidth: 210
          }}
        >
          <button className="dropdown-item" onClick={() => { copyCurrentFrame(); setFrameMenu(null); }}>
            <span>Copiar Frame</span><span style={{ color: 'var(--text-muted)' }}>Ctrl+C</span>
          </button>
          <button className="dropdown-item" onClick={() => { pasteToCurrentFrame(); setFrameMenu(null); }}>
            <span>Colar Frame</span><span style={{ color: 'var(--text-muted)' }}>Ctrl+V</span>
          </button>
          <div className="dropdown-sep" />
          <button className="dropdown-item" onClick={() => { insertFrameAfterCurrent(); setFrameMenu(null); }}>
            <span>Inserir Frame (+ Frame)</span>
          </button>
          <button className="dropdown-item" onClick={() => { duplicateFrameToNext(); setFrameMenu(null); }}>
            <span>Duplicar para Próximo</span><span style={{ color: 'var(--text-muted)' }}>F6</span>
          </button>

          {canSplit && (
            <button className="dropdown-item" onClick={() => {
              useHarmonyStore.getState().splitExposure(frameMenu.layerId, frameMenu.frame);
              setFrameMenu(null);
            }}>Dividir exposição neste quadro</button>
          )}

          {/* Batch operations when a multi-frame range is selected */}
          {selRange && selRange.layerId === frameMenu.layerId && selRange.start !== selRange.end && (
            <>
              <div className="dropdown-sep" />
              <button
                className="dropdown-item"
                onClick={() => {
                  moveFrameRange(selRange.layerId, selRange.start, selRange.end, 1);
                  if (selRange.end + 1 <= totalFrames) {
                    setSelRange({ ...selRange, start: selRange.start + 1, end: selRange.end + 1 });
                  }
                  setFrameMenu(null);
                }}
              >
                <span>Mover Seleção (+1 frame)</span>
              </button>
              <button
                className="dropdown-item"
                onClick={() => {
                  reverseFrameRange(selRange.layerId, selRange.start, selRange.end);
                  setFrameMenu(null);
                }}
              >
                <span>Inverter Ordem (Reverse)</span>
              </button>
              <button
                className="dropdown-item"
                onClick={() => {
                  deleteFrameRange(selRange.layerId, selRange.start, selRange.end);
                  setSelRange(null);
                  setFrameMenu(null);
                }}
              >
                <span>Apagar Frames Selecionados</span>
              </button>
            </>
          )}

          <div className="dropdown-sep" />
          <div style={{ padding: '2px 12px', fontSize: 10, color: 'var(--text-muted)' }}>ETIQUETA DE POSE</div>
          <div style={{ display: 'flex', gap: 4, padding: '4px 10px' }}>
            <button
              type="button"
              className="timeline-key"
              aria-pressed={menuLayer?.frameTags?.[frameMenu.frame] === 'key'}
              onKeyDown={stopTimelineActivation}
              onClick={() => { setFrameTag(frameMenu.layerId, frameMenu.frame, 'key'); setFrameMenu(null); }}
            >
              Key
            </button>
            <button
              className="icon-btn"
              style={{ flex: 1, background: '#f59e0b', color: '#111', fontSize: 10 }}
              onClick={() => { setFrameTag(frameMenu.layerId, frameMenu.frame, 'breakdown'); setFrameMenu(null); }}
            >
              Brk
            </button>
            <button
              className="icon-btn"
              style={{ flex: 1, background: 'var(--accent-gradient)', color: 'var(--bg-app)', fontSize: 10 }}
              onClick={() => { setFrameTag(frameMenu.layerId, frameMenu.frame, 'inbetween'); setFrameMenu(null); }}
            >
              Inb
            </button>
            <button
              className="icon-btn"
              style={{ fontSize: 10 }}
              onClick={() => { setFrameTag(frameMenu.layerId, frameMenu.frame, null); setFrameMenu(null); }}
              title="Limpar Etiqueta"
            >
              ×
            </button>
          </div>

          {availableCels.length > 0 && (
            <>
              <div className="dropdown-sep" />
              <div style={{ padding: '2px 12px', fontSize: 10, color: 'var(--text-muted)' }}>REUTILIZAR CEL (SUBSTITUTION)</div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, padding: '4px 10px', maxHeight: 88, overflowY: 'auto' }}>
                {availableCels.map((srcF) => (
                  <button
                    key={srcF}
                    className="icon-btn"
                    style={{ fontSize: 10, height: 20, background: 'var(--studio-line)' }}
                    onClick={() => {
                      substituteCel(frameMenu.layerId, frameMenu.frame, srcF);
                      setFrameMenu(null);
                    }}
                  >
                    Cel F{srcF}
                  </button>
                ))}
              </div>
            </>
          )}

          <div className="dropdown-sep" />
          <button className="dropdown-item" onClick={() => { clearCurrentFrame(); setFrameMenu(null); }}>
            <span>Limpar Frame</span>
          </button>
          <button className="dropdown-item" onClick={() => { reduceExposureShiftF5(); setFrameMenu(null); }}>
            <span>Remover Frame</span><span style={{ color: 'var(--text-muted)' }}>Shift+F5</span>
          </button>
        </div>
      )}

      {/* Right-Click Layer Context Menu (Merge Selected Ctrl+E, Clipping Mask Ctrl+Alt+G, etc.) */}
      {adjustId && <LayerAdjustments key={adjustId} id={adjustId} close={() => setAdjustId(null)} />}
      {layerMenu && (() => {
        const targetLayer = layers.find((l) => l.id === layerMenu.layerId);
        if (!targetLayer) return null;
        const selectedDrawingLayers = layers.filter(
          (l) => selectedLayerIds.includes(l.id) && l.type === 'drawing' && !l.locked
        );
        const canMergeSelected = selectedDrawingLayers.length >= 2;
        const targetIdx = layers.findIndex((l) => l.id === targetLayer.id);
        const belowLayer = targetIdx >= 0 && targetIdx < layers.length - 1 ? layers[targetIdx + 1] : null;
        const canMergeDown =
          targetLayer.type === 'drawing' &&
          !targetLayer.locked &&
          belowLayer !== null &&
          belowLayer.type === 'drawing' &&
          !belowLayer.locked;

        const menuLeft = Math.max(8, Math.min(layerMenu.x, window.innerWidth - 265));
        const menuTop = Math.max(8, Math.min(layerMenu.y, window.innerHeight - 330));

        return (
          <div
            ref={layerMenuRef}
            data-layer-context-menu="true"
            className="dropdown-menu"
            style={{ position: 'fixed', left: menuLeft, top: menuTop, minWidth: 252, maxHeight: 'calc(100vh - 16px)', overflowY: 'auto', zIndex: 1600 }}
          >
            {targetLayer.type === 'drawing' && (
              <button className="dropdown-item" disabled={targetLayer.locked} onClick={() => {
                setLayerMenu(null);
                setAdjustId(targetLayer.id);
              }}>{targetLayer.adjustment ? 'Editar ajuste…' : 'Ajustes da camada…'}</button>
            )}
            {canMergeSelected && (
              <button
                className="dropdown-item"
                onClick={() => {
                  mergeSelectedLayers();
                  setLayerMenu(null);
                }}
                style={{ fontWeight: 600, color: 'var(--tl-ink)' }}
              >
                <span>Mesclar Camadas Selecionadas ({selectedDrawingLayers.length})</span>
                <span style={{ color: 'var(--text-muted)' }}>Ctrl+E</span>
              </button>
            )}
            {!canMergeSelected && canMergeDown && (
              <button
                className="dropdown-item"
                onClick={() => {
                  mergeLayerDown(targetLayer.id);
                  setLayerMenu(null);
                }}
              >
                <span>Mesclar com Camada Abaixo</span>
                <span style={{ color: 'var(--text-muted)' }}>Ctrl+E</span>
              </button>
            )}
            {targetLayer.type === 'drawing' && (
              <>
                <button
                  className="dropdown-item"
                  onClick={() => {
                    toggleLayerClippingMask(targetLayer.id);
                    setLayerMenu(null);
                  }}
                >
                  <span>{targetLayer.clippingMask ? '✓ ' : ''}Clipping Mask (Recorte)</span>
                  <span style={{ color: 'var(--text-muted)' }}>Ctrl+Alt+G</span>
                </button>
                <button
                  className="dropdown-item"
                  onClick={() => {
                    toggleLayerAlphaLock(targetLayer.id);
                    setLayerMenu(null);
                  }}
                >
                  <span>{targetLayer.alphaLock ? '✓ ' : ''}Travar Transparência (Alpha Lock)</span>
                </button>
              </>
            )}
            <div className="dropdown-sep" />
            <button
              className="dropdown-item"
              onClick={() => {
                setActiveLayer(targetLayer.id);
                addLayer();
                setLayerMenu(null);
              }}
            >
              <span>Nova Camada Acima</span>
              <span style={{ color: 'var(--text-muted)' }}>Ctrl+R</span>
            </button>
            <button
              className="dropdown-item"
              onClick={() => {
                setActiveLayer(targetLayer.id);
                setLayerMenu(null);
                createAdjustment();
              }}
            >
              <span><SlidersHorizontal size={13} /> Nova camada de ajuste</span>
            </button>
            <button
              className="dropdown-item"
              onClick={() => {
                duplicateLayer(targetLayer.id);
                setLayerMenu(null);
              }}
            >
              <span>Duplicar Camada</span>
            </button>
            <div className="dropdown-sep" />
            <button
              className="dropdown-item"
              style={{ color: '#f87171' }}
              onClick={() => {
                deleteSelectedLayers();
                setLayerMenu(null);
              }}
            >
              <span>Excluir Camada{selectedLayerIds.length > 1 ? `s (${selectedLayerIds.length})` : ''}</span>
              <span style={{ color: 'var(--text-muted)' }}>Del</span>
            </button>
          </div>
        );
      })()}
    </>
  );
}
