import { OpacityValue } from './OpacityValue';
import { useRef } from 'react';
import { Diamond } from 'lucide-react';
import { useHarmonyStore } from '../store/useHarmonyStore';
import { postOpacity, type PostGesture } from '../store/postLayers';
import { getInterpolatedLayerTransform } from '../utils/layerResolver';
import type { DrawingLayer } from '../types/harmony';
import './PostOpacity.css';

export function PostOpacity({layer}: {layer: DrawingLayer}) {
  const frame = useHarmonyStore(s => s.currentFrame);
  const gesture = useRef<PostGesture | undefined>(undefined);
  const keyed = !!layer.keyframes?.[frame];
  const value = Math.round(getInterpolatedLayerTransform(layer, frame).opacity * 100);
  const action = (keyed ? 'Remover' : 'Criar') + ' chave de opacidade no quadro ' + frame;
  return <div className="post-opacity">
    <label>Opacidade
      <input type="range" style={{'--amount':value+'%'} as React.CSSProperties} min="0" max="100" value={value} disabled={layer.locked}
        onPointerDown={() => {gesture.current = {};}}
        onLostPointerCapture={() => {gesture.current = undefined;}}
        onPointerUp={() => {gesture.current = undefined;}}
        onChange={e => postOpacity(layer.id, +e.currentTarget.value / 100, gesture.current)} />
    </label>
    <OpacityValue key={layer.id+':'+frame} label="Opacidade da pós-produção" value={value/100}
      disabled={layer.locked} commit={v=>postOpacity(layer.id,v)}/>
    <button type="button" title={action} aria-label={action} aria-pressed={keyed} disabled={layer.locked}
      onClick={() => postOpacity(layer.id)}><Diamond size={13} fill={keyed ? 'currentColor' : 'none'}/></button>
  </div>;
}

export function useOpacityDrag() {
  const gesture = useRef<PostGesture | undefined>(undefined);
  return {
    onPointerDown: () => { gesture.current = {}; },
    onPointerUp: () => { gesture.current = undefined; },
    onLostPointerCapture: () => { gesture.current = undefined; },
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => {
      useHarmonyStore.getState().setSelectedLayersOpacity(+e.currentTarget.value / 100, gesture.current);
    }
  };
}
