import { create } from 'zustand';
import { preference, remember } from './illustration';
import { linear, type ResponseCurve } from '../utils/responseCurve';

const key='pressure.v1';
const saved=preference<Record<string,ResponseCurve>>(key,{});
const curves=Object.fromEntries(Object.entries(saved).filter(([,c])=>
  Array.isArray(c)&&c.length===2&&c.every(v=>Number.isFinite(v)&&v>=0&&v<=1)));
const useCurves=create<Record<string,ResponseCurve>>(()=>curves);

export function usePressureCurve(preset:string,erase=false,alpha=false){
  const base=(erase?'eraser:':'brush:')+preset;
  const id=alpha?"opacity:"+base:base;
  const enabled=useCurves(s=>!!s[id]);
  const curve=useCurves(s=>s[id]??linear);
  function update(next:ResponseCurve){
    useCurves.setState({[id]:next});
  }
  function reset(){
    const copy={...useCurves.getState()};
    delete copy[id];
    useCurves.setState(copy,true);
    remember(key,copy);
  }
  return {curve,enabled,reset,update,save:()=>remember(key,useCurves.getState())};
}
