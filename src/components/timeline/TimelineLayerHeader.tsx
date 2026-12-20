import { memo } from 'react';
import { getInterpolatedLayerTransform } from '../../utils/layerResolver';
import { addPostLayer } from '../../store/postLayers';
import { PostOpacity, useOpacityDrag } from '../PostOpacity';
import { RULER_HEIGHT } from './TimelineRuler';
import { Plus, SlidersHorizontal, FolderPlus, Copy, Layers, Trash2, Video } from 'lucide-react';
import { TimelinePopover } from './TimelinePopover';
import { useLayoutStore } from '../../store/panelLayout';
import { useHarmonyStore } from '../../store/useHarmonyStore';
import type { DrawingLayer } from '../../types/harmony';

interface LayerHeaderProps {
  layerColumnWidth: number;
  compact: boolean;
  layerCount: number;
  animation: boolean;
  layersVisible: boolean;
  toggleControls: () => void;
  createAdjustment: () => void;
  activeLayerId: string;
  activeLayer?: DrawingLayer;
  selectedLayerIds: string[];
}

export const TimelineLayerHeader = memo(function TimelineLayerHeader({
  layerColumnWidth, compact, layerCount, animation, layersVisible, toggleControls,
  createAdjustment, activeLayerId, activeLayer, selectedLayerIds
}: LayerHeaderProps) {
  const frame = useHarmonyStore(s => activeLayer?.keyframes ? s.currentFrame : 1);
  const opacityDrag = useOpacityDrag();
  const {
    addLayer, addFolderLayer, addCameraLayer, duplicateLayer, mergeLayerDown, mergeSelectedLayers,
    deleteSelectedLayers, toggleLayerClippingMask, setLayerBlendMode
  } = useHarmonyStore.getState();

  return (
    <div
      style={{
        width: layerColumnWidth,
        height: RULER_HEIGHT,
        flexShrink: 0,
        position: 'sticky',
        left: 0,
        zIndex: 25,
        background: 'var(--bg-panel-header)',
        borderRight: '1px solid var(--studio-line)',
        padding: '0 8px',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        fontSize: 10.5,
        color: 'var(--text-muted)'
      }}
    >
      <TimelinePopover label={compact ? 'Faixas' : `Camadas (${layerCount})`}>
        {animation && (layersVisible ? (
          <button className="icon-btn" onClick={toggleControls}>
            {compact ? 'Mostrar controles de camada' : 'Compactar faixas'}
          </button>
        ) : (
          <button className="icon-btn" onClick={() => useLayoutStore.getState().reveal('animation', 'layers')}>
            Mostrar painel Camadas
          </button>
        ))}
        <button className="icon-btn" onClick={() => addLayer()} title="Nova Layer">
          <Plus size={13} /> Nova camada
        </button>
        <button className="icon-btn" onClick={()=>window.dispatchEvent(new Event('celsketch:layer-graph'))}>Nós de camadas</button>
        <button className="icon-btn" onClick={createAdjustment}>
          <SlidersHorizontal size={13} /> Nova camada de ajuste
        </button>
        <button className="icon-btn" onClick={() => addPostLayer()}><SlidersHorizontal size={13}/> Pós-produção</button>
        <button className="icon-btn" onClick={() => addFolderLayer()} title="Nova Pasta de Layers">
          <FolderPlus size={13} /> Nova pasta
        </button>
        <button
          className="icon-btn"
          onClick={() => addCameraLayer()}
          title="Adicionar / Selecionar Câmera 2D Animável (Pan, Zoom, Rotação e Tremor)"
          style={{ color: '#38bdf8' }}
        >
          <Video size={13} /> Câmera
        </button>
        <button className="icon-btn" onClick={() => duplicateLayer(activeLayerId)} title="Duplicar Layer">
          <Copy size={12} /> Duplicar camada
        </button>
        <button
          className="icon-btn"
          onClick={() => {
            if (selectedLayerIds.length >= 2) {
              mergeSelectedLayers();
            } else {
              mergeLayerDown(activeLayerId);
            }
          }}
          title={selectedLayerIds.length >= 2 ? 'Mesclar Camadas Selecionadas (Ctrl+E)' : 'Mesclar para Baixo (Ctrl+E)'}
        >
          <Layers size={12} /> Mesclar
        </button>
        <button className="icon-btn" onClick={() => deleteSelectedLayers()} title="Apagar Layer(s) Selecionada(s) (Delete)">
          <Trash2 size={12} /> Excluir camada
        </button>
        {activeLayer && (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 5,
              background: 'var(--bg-input)',
              border: '1px solid var(--studio-line)',
              borderRadius: 5,
              padding: '2px 6px'
            }}
          >
            {activeLayer.postProcess && selectedLayerIds.length <= 1 ? <PostOpacity layer={activeLayer}/> : <>
            <select
              value={activeLayer.blendMode || 'source-over'}
              onChange={(e) =>
                setLayerBlendMode(activeLayer.id, e.target.value as GlobalCompositeOperation)
              }
              className="harmony-input"
              title="Blend Mode"
              style={{ width: 78, padding: '1px 4px', height: 20 }}
            >
              <option value="source-over">Normal</option>
              <option value="multiply">Multiply</option>
              <option value="screen">Screen</option>
              <option value="overlay">Overlay</option>
              <option value="darken">Darken</option>
              <option value="lighten">Lighten</option>
              <option value="color-dodge">Color Dodge</option>
              <option value="color-burn">Color Burn</option>
              <option value="hard-light">Hard Light</option>
              <option value="soft-light">Soft Light</option>
              <option value="difference">Difference</option>
            </select>

            <label style={{ display: 'flex', alignItems: 'center', gap: 3, color: 'var(--text-muted)' }}>
              Opac{selectedLayerIds.length > 1 ? `(${selectedLayerIds.length})` : ''}
              <input
                type="range"
                min={0}
                max={100}
                value={Math.round(getInterpolatedLayerTransform(activeLayer, frame).opacity * 100)}
                {...opacityDrag}
                style={{ width: 48, accentColor: 'var(--accent-blue)' }}
              />
            </label></>}

            {activeLayer.type === 'drawing' && (
              <button
                data-clipping-toolbar-btn="true"
                className="icon-btn"
                onClick={() => toggleLayerClippingMask(activeLayer.id)}
                title={
                  activeLayer.clippingMask
                    ? 'Clipping Mask ATIVO — clique ou aperte Ctrl+Alt+G para desativar'
                    : 'Ativar Clipping Mask na camada abaixo (Ctrl+Alt+G)'
                }
                style={
                  activeLayer.clippingMask
                    ? {
                        height: 20,
                        padding: '0 6px',
                        gap: 3,
                        background: 'rgba(244, 63, 94, 0.28)',
                        borderColor: '#f43f5e',
                        color: 'var(--text-main)',
                        fontWeight: 700,
                        fontSize: 10,
                        boxShadow: '0 0 8px rgba(244, 63, 94, 0.35)'
                      }
                    : {
                        height: 20,
                        padding: '0 6px',
                        gap: 3,
                        fontSize: 10,
                        color: 'var(--text-muted)'
                      }
                }
              >
                <svg width="11" height="11" viewBox="0 0 12 12" fill="none">
                  <path
                    d="M3 2v4.5A1.5 1.5 0 0 0 4.5 8H9M9 8l-2-2M9 8l-2 2"
                    stroke="currentColor"
                    strokeWidth="1.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
                <span>{activeLayer.clippingMask ? 'Clip ON' : 'Clip'}</span>
              </button>
            )}
          </div>
        )}
      </TimelinePopover>
    </div>
  );
});
