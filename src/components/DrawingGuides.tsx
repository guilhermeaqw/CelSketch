import {formatShortcutLabel} from '../utils/shortcuts';
import { createPortal } from 'react-dom';
import { useToolFlyout } from './useToolFlyout';
import { Box, Circle, FlipHorizontal } from 'lucide-react';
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
  const { triggerRef, flyoutRef, triggerOpen, openWithFocus, onTriggerKeyDown, onFlyoutKeyDown } =
    useToolFlyout(position, open, close);
  const mode = useHarmonyStore(s => s.perspectiveMode);
  const setMode = useHarmonyStore(s => s.setPerspectiveMode);
  const symmetry = useHarmonyStore(s=>s.symmetrySettings.mode);
  const update = useHarmonyStore(s=>s.setSymmetrySettings);
  const keys=useHarmonyStore(s=>s.customShortcuts);
  const mirrored = useHarmonyStore(s => s.symmetryMode === 'vertical');
  const toggle = useHarmonyStore(s => s.toggleSymmetry);

  return <div className="tools-section drawing-guides" role="group" aria-label="Guias de desenho">
    <div ref={triggerRef} data-tool-group="perspective" onMouseEnter={triggerOpen} onMouseLeave={scheduleClose}>
      <button type="button" className="tool-btn" aria-label="Perspectiva"
        aria-expanded={!!position} aria-controls={position ? 'tools-perspective' : undefined}
        data-enabled={mode !== 0} title={`Perspectiva (${formatShortcutLabel(keys.perspective_guide)}) — ${modes[mode]}`}
        onKeyDown={onTriggerKeyDown}
        onClick={event => event.detail === 0 ? openWithFocus() : triggerOpen()}
        onContextMenu={event => { event.preventDefault(); triggerOpen(); }}>
        <Box size={16} aria-hidden="true"/>
        {mode !== 0 && <span aria-hidden="true">{mode === 4 ? '◉' : mode}</span>}
      </button>
    </div>
    {position && createPortal(
      <div ref={flyoutRef} id="tools-perspective" onKeyDown={onFlyoutKeyDown}
        onClickCapture={event => { if (event.detail === 0) triggerRef.current?.querySelector('button')?.focus(); }}
        className="tools-flyout" data-tools-flyout="perspective"
        role="group" aria-label="Perspectiva" style={{ left: position.left, top: position.top }}
        onMouseEnter={cancelClose} onMouseLeave={scheduleClose}>
        <div className="tools-flyout-title">Perspectiva</div>
        {modes.map((name, index) => (
          <button key={name} type="button" data-current={mode === index ? '' : undefined} aria-pressed={mode === index}
            onClick={() => { setMode(index as typeof mode); close(); }}>
            <Box size={16} aria-hidden="true" />
            <span>{name}</span>
          </button>
        ))}
        <div className="tools-flyout-title">Réguas</div>
        <button type="button" onClick={()=>{close();window.dispatchEvent(new CustomEvent('celsketch:toggle-ellipse-ruler'))}}><Circle size={16} aria-hidden="true"/><span>Elipse</span></button>
        <div className="tools-flyout-title">Simetria</div>
        {(['vertical','horizontal','cross','radial'] as const).map((value,i)=>
          <button key={value} aria-pressed={mirrored && symmetry===value} onClick={()=>{
            if(mirrored && symmetry===value)toggle();
            else {update({mode:value});if(!mirrored)toggle()}
            close();
          }}><FlipHorizontal size={16} aria-hidden="true"/><span>{['Vertical','Horizontal','Cruzada','Radial'][i]}</span></button>)}
      </div>, document.body
    )}
    <button type="button" className="tool-btn" title={'Simetria ('+formatShortcutLabel(keys.symmetry_guide)+')'} aria-label="Simetria"
      aria-pressed={mirrored} data-enabled={mirrored} onClick={toggle}>
      <FlipHorizontal size={16}/>
    </button>
  </div>;
}
