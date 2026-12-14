import { useMemo } from 'react';
import { create } from 'zustand';
import { preference, remember } from './illustration';
import { linear, mixCurves, type ResponseCurve } from '../utils/responseCurve';

const key='pressure.v1';
const saved=preference<Record<string,ResponseCurve>>(key,{});
const curves=Object.fromEntries(Object.entries(saved).filter(([,c])=>
  Array.isArray(c)&&c.length===2&&c.every(v=>Number.isFinite(v)&&v>=0&&v<=1)));
const useCurves=create<Record<string,ResponseCurve>>(()=>curves);

const linkKey='curveLinks.v1';
const links=create<Record<string,boolean>>(()=>preference(linkKey,{}));

export function usePressureCurve(preset:string,erase=false,alpha=false){
  const base=(erase?'eraser:':'brush:')+preset;
  const linked=links(s=>s[base]===true);
  function toggleLink(){
    links.setState({[base]:!linked});
    remember(linkKey,links.getState());
  }
  const id=alpha&&!linked?"opacity:"+base:base;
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
  return {curve,enabled:enabled||(alpha&&linked),linked,toggleLink,reset,update,save:()=>remember(key,useCurves.getState())};
}

export type Source=0|1|2|3;
type Routes=readonly [Source,Source];
const defaults:Routes=[1,2];
const routingKey='brushOutputs.v1';
const routing=create<Record<string,Routes>>(()=>preference(routingKey,{}));
export function useOutputs(preset:string,erase:boolean){
  const id=(erase?'eraser:':'brush:')+preset;
  const saved=routing(s=>s[id]);
  const outputs=Array.isArray(saved)&&saved.length===2&&saved.every(n=>[0,1,2,3].includes(n))?saved:defaults;
  function connect(channel:0|1,source:Source){
    const next:Routes=channel===0?[source,outputs[1]]:[outputs[0],source];
    routing.setState({[id]:next});
    remember(routingKey,routing.getState());
  }
  return {outputs,connect};
}

type Input=0|1|2;
type Mix={a:Input;b:Input;percent:number};
const mixKey='brushMix.v1';
const mixes=create<Record<string,Mix>>(()=>preference(mixKey,{}));
const standard:Mix={a:1,b:2,percent:50};
export function useMix(preset:string,erase:boolean){
  const id=(erase?'eraser:':'brush:')+preset;
  const saved=mixes(s=>s[id]);
  const mix=saved&&[saved.a,saved.b].every(v=>[0,1,2].includes(v))&&
    Number.isInteger(saved.percent)&&saved.percent>=0&&saved.percent<=100?saved:standard;
  function change(patch:Partial<Mix>){
    mixes.setState({[id]:{...mix,...patch}});
    remember(mixKey,mixes.getState());
  }
  return {mix,change};
}

// Both cubics share the same horizontal handles, so interpolation is exact.
export function useOutputCurve(preset:string,erase=false,alpha=false){
  const {outputs}=useOutputs(preset,erase);
  const source=outputs[alpha?1:0];
  const {mix}=useMix(preset,erase);
  const size=usePressureCurve(preset,erase);
  const opacity=usePressureCurve(preset,erase,true);
  const curve=useMemo<ResponseCurve>(()=>{
    const inputs=[linear,size.curve,opacity.curve];
    if(source!==3)return inputs[source];
    const a=inputs[mix.a],b=inputs[mix.b],t=mix.percent/100;
    return mixCurves(a,b,t);
  },[size.curve,opacity.curve,mix,source]);
  return {curve,enabled:source!==2||opacity.enabled};
}
