import {formatShortcutLabel} from '../utils/shortcuts';
import { createPortal } from 'react-dom';
import { useMenuBounds } from './useMenuBounds';
import { Box, FlipHorizontal } from 'lucide-react';
import { useHarmonyStore } from '../store/useHarmonyStore';
import './DrawingGuides.css';

const modes = ['Desativada', '1 ponto de fuga', '2 pontos de fuga', '3 pontos de fuga', 'Olho de peixe'];

interface GuideMenuProps {
  position: { left: number; top: number } | null;
  open: (rect: DOMRect) => void;
  cancelClose: () => void;
  scheduleClose: () => void;
  close: () => void;
}

export function DrawingGuides({ position, open, cancelClose, scheduleClose, close }: GuideMenuProps) {
  const menu = useMenuBounds(position?.left, position?.top);
  const mode = useHarmonyStore(s => s.perspectiveMode);
  const setMode = useHarmonyStore(s => s.setPerspectiveMode);
  const symmetry = useHarmonyStore(s=>s.symmetrySettings.mode);
  const update = useHarmonyStore(s=>s.setSymmetrySettings);
  const keys=useHarmonyStore(s=>s.customShortcuts);
  const mirrored = useHarmonyStore(s => s.symmetryMode === 'vertical');
  const toggle = useHarmonyStore(s => s.toggleSymmetry);

  return <div className="tools-section drawing-guides" role="group" aria-label="Guias de desenho">
    <label className="tool-btn" data-tool-group="perspective" data-open={!!position}
      onMouseEnter={event => open(event.currentTarget.getBoundingClientRect())}
      onMouseLeave={scheduleClose} onPointerDown={close} onKeyDown={close} data-enabled={mode !== 0} title={`Perspectiva (${formatShortcutLabel(keys.perspective_guide)}) — ${modes[mode]}`}>
      <Box size={16} aria-hidden="true"/>
      <span aria-hidden="true">{mode === 0 ? '▾' : mode === 4 ? '◉' : mode}</span>
      <select aria-label="Perspectiva" value={mode}
        onChange={event => setMode(Number(event.currentTarget.value) as typeof mode)}>
        {modes.map((name, index) => <option key={name} value={index}>{name}</option>)}
      </select>
    </label>
    {position && createPortal(
      <div ref={menu} className="tools-flyout" data-tools-flyout="perspective"
        role="group" aria-label="Perspectiva" style={{ left: position.left, top: position.top }}
        onMouseEnter={cancelClose} onMouseLeave={scheduleClose}>
        <div className="tools-flyout-title">Perspectiva</div>
        {modes.map((name, index) => (
          <button key={name} type="button" tabIndex={-1} aria-pressed={mode === index}
            onClick={() => { setMode(index as typeof mode); close(); }}>
            <Box size={16} aria-hidden="true" />
            <span>{name}</span>
          </button>
        ))}
        <div className="tools-flyout-title">Réguas</div>
        <button type="button" onClick={()=>{close();window.dispatchEvent(new CustomEvent('celsketch:toggle-ellipse-ruler'))}}>Elipse</button>
        <div className="tools-flyout-title">Simetria</div>
        {(['vertical','horizontal','cross','radial'] as const).map((value,i)=>
          <button key={value} aria-pressed={mirrored && symmetry===value} onClick={()=>{
            if(mirrored && symmetry===value)toggle();
            else {update({mode:value});if(!mirrored)toggle()}
            close();
          }}><FlipHorizontal size={14}/>{['Vertical','Horizontal','Cruzada','Radial'][i]}</button>)}
      </div>, document.body
    )}
    <button type="button" className="tool-btn" title={'Simetria ('+formatShortcutLabel(keys.symmetry_guide)+')'} aria-label="Simetria"
      aria-pressed={mirrored} data-enabled={mirrored} onClick={toggle}>
      <FlipHorizontal size={16}/>
    </button>
  </div>;
}
