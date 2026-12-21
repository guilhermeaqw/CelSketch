import { selectPixels } from '../useLayerSelection';
import { memo } from 'react';
import { ChevronDown, ChevronRight, Eye, EyeOff, Lock, Unlock, Video } from 'lucide-react';
import { LayerThumbnail } from '../LayerThumbnail';
import type { useLayerDrag } from '../useLayerDrag';
import { useHarmonyStore } from '../../store/useHarmonyStore';
import type { DrawingLayer } from '../../types/harmony';
import type { useTimelineMenus } from './TimelineMenus';
import type { useTimelineSelection } from './useTimelineSelection';
import { TimelineDrawingControls } from './TimelineDrawingControls';

interface LabelProps {
  layer: DrawingLayer;
  activeLayerId: string;
  selectedLayerIds: string[];
  clipBaseLayer?: DrawingLayer;
  isClipBase: boolean;
  compact: boolean;
  layerColumnWidth: number;
  beginMove: ReturnType<typeof useLayerDrag>;
  menus: ReturnType<typeof useTimelineMenus>;
  setTimelineFocus: ReturnType<typeof useTimelineSelection>['setTimelineFocus'];
  editingLayerId: string | null;
  setEditingLayerId: (id: string | null) => void;
  editingName: string;
  setEditingName: (name: string) => void;
}

export const TimelineLayerLabel = memo(function TimelineLayerLabel({
  layer, activeLayerId, selectedLayerIds, clipBaseLayer, isClipBase, compact, layerColumnWidth,
  beginMove, menus, setTimelineFocus, editingLayerId, setEditingLayerId, editingName, setEditingName
}: LabelProps) {
  const { setFrameMenu, setLayerMenu, setAdjustId } = menus;
  const {
    toggleSelectLayer, setActiveLayer, toggleFolderCollapse, toggleLayerVisibility,
    toggleLayerLock, renameLayer
  } = useHarmonyStore.getState();
  const isActive = layer.id === activeLayerId;
  const isSelected = selectedLayerIds.includes(layer.id);
  const isChild = Boolean(layer.parentId);
  const isClipped = layer.type === 'drawing' && Boolean(layer.clippingMask);

  return (
    <div
      className="timeline-layer-label"
      data-current={isActive}
      data-visible={layer.visible}
      data-layer-row={layer.id}
      data-layer-name={layer.name}
      data-clipping={layer.clippingMask ? 'true' : 'false'}
      data-move-layer={layer.id} data-child={!!layer.parentId}
      onPointerDown={beginMove}
      onClick={(e) => {
        setLayerMenu(null);
        setFrameMenu(null);
        setTimelineFocus('layers');
        toggleSelectLayer(layer.id, e.ctrlKey || e.metaKey, e.shiftKey);
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
        setFrameMenu(null);
        setTimelineFocus('layers');
        if (!selectedLayerIds.includes(layer.id)) {
          setActiveLayer(layer.id);
        }
        setLayerMenu({ x: e.clientX, y: e.clientY, layerId: layer.id });
      }}
      title={
        isClipped
          ? clipBaseLayer
            ? `Clipping Mask ATIVO → recortado em "${clipBaseLayer.name}" (Ctrl+Alt+G para desativar)`
            : 'Clipping Mask ATIVO, mas sem camada de desenho abaixo!'
          : isClipBase
          ? 'Camada base de Clipping Mask • Botão direito: opções • Arraste para reordenar'
          : 'Arraste para reordenar · Botão direito para mais opções'
      }
      style={{
        width: layerColumnWidth,
        height: 26,
        flexShrink: 0,
        position: 'sticky',
        left: 0,
        zIndex: 15,
        display: 'flex',
        alignItems: 'center',
        padding: isClipped ? `0 3px 0 ${isChild ? 16 : 7}px` : `0 6px 0 ${isChild ? 20 : 6}px`,
        gap: isClipped ? 1 : 4,
        backgroundColor: isActive ? 'var(--tl-active)' : isSelected ? 'var(--tl-selected)' : 'var(--bg-panel-header)',
        backgroundImage: isClipped ? 'linear-gradient(90deg, #f43f5e42, transparent 52%)' : undefined,
        boxShadow: isClipped
          ? clipBaseLayer
            ? 'inset 4px 0 0 #f43f5e'
            : 'inset 4px 0 0 #f59e0b'
          : undefined,
        borderRight: '1px solid var(--studio-line)',
        cursor: 'grab'
      }}
    >
      {layer.type === 'folder' && (
        <button
          title="Ctrl+clique para selecionar o conteúdo visível da pasta"
          onPointerDown={e=>{if(e.ctrlKey || e.metaKey) e.stopPropagation();}}
          onClick={(e) => {
            e.stopPropagation();
            if (e.ctrlKey || e.metaKey) void selectPixels({layerId:layer.id});
            else toggleFolderCollapse(layer.id);
          }}
          style={{ background: 'none', border: 'none', color: 'var(--text-main)', cursor: 'pointer', padding: 0 }}
        >
          {layer.collapsed ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
        </button>
      )}

      {!compact && (
        <button
          onClick={(e) => {
            e.stopPropagation();
            toggleLayerVisibility(layer.id);
          }}
          style={{ background: 'none', border: 'none', color: layer.visible ? 'var(--text-main)' : 'var(--text-muted)', cursor: 'pointer' }}
          aria-label={layer.visible ? `Ocultar ${layer.name}` : `Mostrar ${layer.name}`}
          title="Visibilidade"
        >
          {layer.visible ? <Eye size={12} /> : <EyeOff size={12} />}
        </button>
      )}
      {layer.type === 'camera' && (
        <>
          <Video size={12} color="#38bdf8" style={{ flexShrink: 0 }} />
          <button
            onClick={(e) => {
              e.stopPropagation();
              toggleLayerLock(layer.id);
            }}
            style={{ background: 'none', border: 'none', color: layer.locked ? '#f59e0b' : 'var(--text-muted)', cursor: 'pointer' }}
            title="Bloquear Câmera"
          >
            {layer.locked ? <Lock size={11} /> : <Unlock size={11} />}
          </button>
        </>
      )}

      <span
        style={{
          width: 7,
          height: 7,
          borderRadius: 2,
          background: layer.tagColor,
          flexShrink: 0
        }}
      />

      {!compact && layer.type === 'drawing' && (
        <span title={layer.adjustment ? 'Camada de ajuste · Duplo clique para editar' : layer.locked ? layer.name : 'Duplo clique para ajustar a camada'}
          onDoubleClick={() => { if (!layer.locked) setAdjustId(layer.id); }}>
          <LayerThumbnail layer={layer} />
        </span>
      )}
      {editingLayerId === layer.id ? (
        <input
          autoFocus
          className="harmony-input"
          value={editingName}
          onClick={(e) => e.stopPropagation()}
          onChange={(e) => setEditingName(e.target.value)}
          onBlur={() => {
            if (editingName.trim()) renameLayer(layer.id, editingName.trim());
            setEditingLayerId(null);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              if (editingName.trim()) renameLayer(layer.id, editingName.trim());
              setEditingLayerId(null);
            } else if (e.key === 'Escape') {
              setEditingLayerId(null);
            }
          }}
          style={{ flex: 1, minWidth: 0, height: 20, fontSize: 11 }}
        />
      ) : (
        <>
          <span
            onDoubleClick={(e) => {
              e.stopPropagation();
              if (layer.adjustment && !layer.locked && !e.altKey) {
                setAdjustId(layer.id);
                return;
              }
              setEditingLayerId(layer.id);
              setEditingName(layer.name);
            }}
            title={compact ? layer.name : layer.adjustment ? 'Duplo clique para editar o ajuste · Alt + duplo clique para renomear' : isClipBase ? 'Camada base de Clipping Mask • Duplo-clique para renomear' : 'Duplo-clique para renomear'}
            style={{
              fontSize: 11,
              color: 'var(--text-main)',
              fontWeight: isActive ? 700 : isClipped ? 600 : 400,
              textDecoration: isClipBase ? 'underline' : undefined,
              textDecorationStyle: isClipBase ? 'dashed' : undefined,
              textDecorationColor: isClipBase ? '#fb7185' : undefined,
              textUnderlineOffset: isClipBase ? 2 : undefined,
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
              flex: 1
            }}
          >
            {layer.type === 'folder' && <span title="Ctrl+clique para selecionar o conteúdo visível da pasta"
              onPointerDown={e=>{if(e.ctrlKey || e.metaKey) e.stopPropagation();}}
              onClick={e=>{if(e.ctrlKey || e.metaKey){e.stopPropagation(); void selectPixels({layerId:layer.id});}}}
            >📁 </span>}{layer.name}
          </span>
        </>
      )}
      {layer.type !== 'folder' && layer.type !== 'camera' && (
        <TimelineDrawingControls
          layer={layer} compact={compact} clipBaseLayer={clipBaseLayer} isClipped={isClipped}
        />
      )}

    </div>
  );
});
