import './PanelContents.css';
import { StudioNav } from './StudioNav';
import { Palette, SlidersHorizontal, Brush, Paintbrush } from 'lucide-react';
import { useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useHarmonyStore } from '../store/useHarmonyStore';
import { BrushGalleryTab, brushLabel } from './rightpanel/BrushGalleryTab';
import { ColorPanelTab } from './rightpanel/ColorPanelTab';
import { useStudio } from '../store/illustration';
import { useLayoutStore } from '../store/panelLayout';
import { CameraControls } from './rightpanel/CameraControls';
import { DrawingControls, EraserControls } from './rightpanel/BrushControls';
import { BucketControls, EncloseFillControls } from './rightpanel/FillControls';
import { GradientControls } from './rightpanel/GradientControls';
import { LiquifyControls } from './rightpanel/LiquifyControls';
import { SelectionControls } from './rightpanel/SelectionControls';
import { TextControls, useFontBrowser } from './rightpanel/TextControls';

function openBrushes() {
  useLayoutStore.getState().reveal(useStudio.getState().workspace, 'brushes');
}

export function BrushPicker({ onOpen = openBrushes }: { onOpen?: () => void } = {}) {
  const favorites = useStudio(s => s.favorites);
  const preset = useHarmonyStore(s => s.activeBrushPreset);
  const { selectBrushPreset } = useHarmonyStore.getState();
  return <div className="illustration-brushes" role="group" aria-label="Pincéis">
    <button className="icon-btn" title="Abrir galeria de pincéis" onClick={onOpen}><Paintbrush size={14}/><span>{brushLabel(preset)}</span></button>
    {favorites.length > 0 && <select className="harmony-input" aria-label="Pincéis favoritos" value={favorites.includes(preset) ? preset : ''} onChange={e => {
      const id = favorites.find(item => item === e.target.value);
      if (id) selectBrushPreset(id);
    }}><option value="" disabled>Favoritos</option>{favorites.map(id => <option key={id} value={id}>{brushLabel(id)}</option>)}</select>}
  </div>;
}

function ColorControls() {
  const { activeColor, secondaryColor, setActiveColor, pushRecentColor, swapColors } =
    useHarmonyStore(useShallow(s => ({
      activeColor: s.activeColor,
      secondaryColor: s.secondaryColor,
      setActiveColor: s.setActiveColor,
      pushRecentColor: s.pushRecentColor,
      swapColors: s.swapColors
    })));
  return (
    <ColorPanelTab
      activeColor={activeColor}
      secondaryColor={secondaryColor}
      onChangeColor={setActiveColor}
      onPushRecentColor={pushRecentColor}
      onSwapColors={swapColors}
    />
  );
}

export function ColorPanel() {
  return (
    <div className="right-pane panel-contents" data-inspector="colour">
      <ColorControls />
    </div>
  );
}

const toolTabs = [
  { id: 'properties', label: 'Ferramenta', icon: SlidersHorizontal },
  { id: 'brushes', label: 'Pincéis', icon: Brush }
] as const;
const inspectorTabs = [{ id: 'colour', label: 'Cor', icon: Palette }, ...toolTabs] as const;

export function PropertiesPanel() {
  return (
    <div className="right-pane panel-contents" data-inspector="properties">
      <ToolContents onOpen={openBrushes} />
    </div>
  );
}

function BrushContents({ onSelected }: { onSelected?: () => void }) {
  const activeTool = useHarmonyStore(s => s.activeTool);
  const activeBrushPreset = useHarmonyStore(s => s.activeBrushPreset);
  const eraserPreset = useHarmonyStore(s => s.eraserPreset);
  const { selectBrushPreset, setEraserPreset } = useHarmonyStore.getState();
  return (
    <BrushGalleryTab
      activeTool={activeTool}
      activeBrushPreset={activeBrushPreset}
      eraserPreset={eraserPreset}
      onSelectBrush={preset => { selectBrushPreset(preset); onSelected?.(); }}
      onSelectEraser={setEraserPreset}
    />
  );
}

export function BrushesPanel() {
  return (
    <div className="right-pane panel-contents" data-inspector="brushes">
      <BrushContents />
    </div>
  );
}

// Compatibility for hosts that still dock all three tabs together.
export function RightPanel() {
  const tab = useHarmonyStore(s => s.rightTab);
  const setRightTab = useHarmonyStore(s => s.setRightTab);
  return (
    <div className="right-pane" data-inspector={tab}>
      <StudioNav label="Inspetor" value={tab} onChange={setRightTab} choices={inspectorTabs} />
      {tab === 'colour' ? <ColorControls /> : tab === 'brushes'
        ? <BrushContents onSelected={() => setRightTab('properties')} />
        : <ToolContents onOpen={() => setRightTab('brushes')} />}
    </div>
  );
}

function ToolContents({ onOpen }: { onOpen: () => void }) {
  const hasFavorites = useStudio(s => s.favorites.length > 0);
  const illustration = useStudio(s => s.workspace === 'illustration');
  const [showEffectPicker, setShowEffectPicker] = useState(false);
  const fonts = useFontBrowser();
  const activeTool = useHarmonyStore(s => s.activeTool);
  const camera = useHarmonyStore(s => {
    const layer = s.layers.find(l => l.id === s.activeLayerId);
    return layer?.type === 'camera' ? layer : undefined;
  });

  function controls() {
    if (camera) {
      return <CameraControls activeLayerObj={camera} showEffectPicker={showEffectPicker} setShowEffectPicker={setShowEffectPicker} />;
    }
    switch (activeTool) {
      case 'gradient': return <GradientControls />;
      case 'enclosefill': return <EncloseFillControls />;
      case 'paint':
      case 'magicwand': return <BucketControls />;
      case 'liquify': return <LiquifyControls />;
      case 'eraser': return <EraserControls />;
      case 'text': return <TextControls {...fonts} />;
      case 'lasso':
      case 'polylasso':
      case 'rectselect':
      case 'ellipseselect':
      case 'eyedropper':
      case 'hand':
      case 'zoom': return <SelectionControls />;
      default: return <DrawingControls onOpen={onOpen} />;
    }
  }

  return (
    <>
      {(hasFavorites || (illustration && activeTool !== 'brush' && activeTool !== 'pencil')) && <BrushPicker onOpen={onOpen} />}
      <div style={{ flex: 1, overflowY: 'auto' }}>{controls()}</div>
    </>
  );
}
