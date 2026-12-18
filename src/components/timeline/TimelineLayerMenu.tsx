import { SlidersHorizontal } from 'lucide-react';
import { useHarmonyStore } from '../../store/useHarmonyStore';
import type { DrawingLayer } from '../../types/harmony';
import type { useTimelineMenus } from './useTimelineMenus';

interface LayerMenuProps {
  menus: Pick<ReturnType<typeof useTimelineMenus>,
    'layerMenu' | 'setLayerMenu' | 'layerMenuRef' | 'setAdjustId' | 'createAdjustment'>;
  layers: DrawingLayer[];
  selectedLayerIds: string[];
}

export function TimelineLayerMenu({ menus, layers, selectedLayerIds }: LayerMenuProps) {
  const { layerMenu, setLayerMenu, layerMenuRef, setAdjustId, createAdjustment } = menus;
  if (!layerMenu) return null;
  const {
    mergeSelectedLayers, mergeLayerDown,
    toggleLayerClippingMask, toggleLayerAlphaLock, setActiveLayer, addLayer, duplicateLayer,
    deleteSelectedLayers
  } = useHarmonyStore.getState();
  const targetLayer = layers.find((l) => l.id === layerMenu.layerId);
  if (!targetLayer) return null;
  const selectedDrawingLayers = layers.filter(
    (l) => selectedLayerIds.includes(l.id) && l.type === 'drawing' && !l.locked
  );
  const folder = targetLayer.type === 'folder';
  const canMergeSelected = !folder && selectedDrawingLayers.length >= 2;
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
      {!canMergeSelected && (canMergeDown || (folder && !targetLayer.locked)) && (
        <button
          className="dropdown-item"
          onClick={() => {
            mergeLayerDown(targetLayer.id);
            setLayerMenu(null);
          }}
        >
          <span>{folder ? 'Mesclar grupo' : 'Mesclar com Camada Abaixo'}</span>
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
}
