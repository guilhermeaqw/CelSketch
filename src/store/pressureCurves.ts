import {stampChannels,useStampMedia,type Stamp,type StampMedia,type StampModulation} from '../utils/stampLibrary';
import {dryGraph,dryPreset} from '../utils/dryBrushes';
import { isSmudge } from '../utils/brushCatalog';
import { compileProgram, operations, type Operation } from '../utils/brushProgram';
import { sumiGraph } from '../utils/sumiGraph';
import { useMemo } from 'react';
import { create } from 'zustand';
import { preference, remember, rememberSoon } from './illustration';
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
  return {curve,enabled:enabled||(alpha&&linked),linked,toggleLink,reset,update,save:()=>rememberSoon(key,()=>useCurves.getState())};
}

type Pair=[number,number];
export type BrushNode={
  name?:string;kind:'mix'|'curve'|'noise'|'random'|'math'|'time'|'stamp';
  media?:string;spacing?:number;speed?:number;modulation?:StampModulation<number>;
  weight?:number;weightInput?:number;
  wave?:'sine'|'triangle'|'ramp'|'pulse';frequency?:number;op?:Operation;scale?:number;seed?:number;
  inputs:Pair;percent:number;curve:ResponseCurve;
};
export type Graph={stamp?:number;overlays?:number[];shape?:number;outputs:Pair;nodes:BrushNode[]};
const graphKey='brushGraph.v1';
const legacyOutputs=preference<Record<string,Pair>>('brushOutputs.v1',{});
const legacyMix=preference<Record<string,{a:number;b:number;percent:number}>>('brushMix.v1',{});

export function depends(nodes:BrushNode[],source:number,target:number){
  const seen=new Set<number>(), stack=[source];
  while(stack.length){
    const id=stack.pop()!;
    if(id===target)return true;
    if(seen.has(id))continue;
    seen.add(id);
    const node=nodes[id-3];
    if(node?.kind==='mix'||node?.kind==='math')stack.push(...node.inputs);
    if(node?.kind==='stamp'){
      if(node.modulation)stack.push(...Object.values(node.modulation));
      if(node.weightInput!==undefined)stack.push(node.weightInput);
    }
  }
  return false;
}

function valid(g:Graph){
  const inRange=(i:number)=>Number.isInteger(i)&&i>=0&&i<3+g.nodes.length;
  const source=(i:number)=>inRange(i)&&g.nodes[i-3]?.kind!=='stamp';
  const stamp=(i:number)=>inRange(i)&&g.nodes[i-3]?.kind==='stamp';
  const pair=(p:Pair,check=source)=>Array.isArray(p)&&p.length===2&&p.every(check);
  return g&&Array.isArray(g.nodes)&&pair(g.outputs)&&(g.shape===undefined||source(g.shape))&&
    (g.stamp===undefined||stamp(g.stamp))&&
    (g.overlays===undefined||Array.isArray(g.overlays)&&g.overlays.length<=3&&
      (g.overlays.length===0||g.stamp!==undefined)&&new Set(g.overlays).size===g.overlays.length&&
      g.overlays.every(id=>id!==g.stamp&&stamp(id)))&&
    g.nodes.every(n=>n&&
    ['mix','curve','math','noise','random','time','stamp'].includes(n.kind)&&
    (n.weight===undefined||n.kind==='stamp'&&Number.isFinite(n.weight)&&n.weight>=0&&n.weight<=100)&&
    (n.weightInput===undefined||n.kind==='stamp'&&source(n.weightInput))&&
    (n.modulation===undefined||n.kind==='stamp'&&n.modulation!==null&&typeof n.modulation==='object'&&
      !Array.isArray(n.modulation)&&Object.entries(n.modulation).every(([key,id])=>
        stampChannels.some(channel=>channel===key)&&source(id)))&&
    (n.speed===undefined||Number.isFinite(n.speed)&&n.speed>=.1&&n.speed<=4)&&
    (n.spacing===undefined||Number.isFinite(n.spacing)&&n.spacing>=10&&n.spacing<=200)&&
    (n.wave===undefined||['sine','triangle','ramp','pulse'].includes(n.wave))&&
    (n.frequency===undefined||Number.isFinite(n.frequency)&&n.frequency>=.1&&n.frequency<=12)&&
    (n.op===undefined||Object.prototype.hasOwnProperty.call(operations,n.op))&&
    (n.scale===undefined||Number.isFinite(n.scale)&&n.scale>=1&&n.scale<=256)&&
    (n.seed===undefined||Number.isInteger(n.seed))&&pair(n.inputs,n.kind==='mix'||n.kind==='math'?source:inRange)&&
    Number.isFinite(n.percent)&&n.percent>=0&&n.percent<=100&&
    Array.isArray(n.curve)&&n.curve.length===2&&n.curve.every(v=>Number.isFinite(v)&&v>=0&&v<=1))&&
    g.nodes.every((n,i)=>(n.kind!=='math'&&n.kind!=='mix')||!n.inputs.some(id=>depends(g.nodes,id,i+3)));
}
const savedGraphs=preference<Record<string,Graph>>(graphKey,{});
const graphs=create<Record<string,Graph>>(()=>Object.fromEntries(Object.entries(savedGraphs??{}).filter(([,g])=>valid(g))));
function migrate(id:string):Graph{
  const dry=dryPreset(id.split(':')[1]);
  if(dry)return dryGraph(dry).graph;
  if(id.endsWith(':node_sumi'))return sumiGraph();
  const m=legacyMix?.[id];
  const old:Graph={outputs:legacyOutputs?.[id]??[1,2],nodes:[
    {kind:'mix',inputs:[m?.a??1,m?.b??2],percent:m?.percent??50,curve:linear}
  ]};
  return valid(old)?old:{outputs:[1,2],nodes:[{kind:'mix',inputs:[1,2],percent:50,curve:linear}]};
}
export function useGraph(preset:string,erase:boolean){
  const id=(erase?'eraser:':'brush:')+preset;
  const fallback=useMemo(()=>migrate(id),[id]);
  const graph=graphs(s=>s[id]??fallback);
  function save(next:Graph){
    if(!valid(next))return;
    graphs.setState({[id]:next});
    rememberSoon(graphKey,()=>graphs.getState());
  }
  return {graph,save,id};
}

export function removeNode(graph:Graph,id:number):Graph{
  const shift=(x:number,fallback:number)=>x===id?fallback:x>id?x-1:x;
  const remap=(p:Pair):Pair=>{
    return [shift(p[0],1),shift(p[1],2)];
  };
  const tips=graph.stamp===undefined?[]:[graph.stamp,...(graph.overlays??[])];
  const [stamp,...overlays]=tips.filter(tip=>tip!==id).map(tip=>shift(tip,0));
  return {stamp,...(overlays.length?{overlays}:{}),
    shape:graph.shape===undefined?undefined:shift(graph.shape,1),outputs:remap(graph.outputs),
    nodes:graph.nodes.filter((_,i)=>i+3!==id)
    .map(n=>{
      const next={...n,inputs:remap(n.inputs)};
      if(n.weightInput===id)delete next.weightInput;
      else if(n.weightInput!==undefined)next.weightInput=shift(n.weightInput,0);
      if(n.modulation){
        const modulation:StampModulation<number>={};
        for(const channel of stampChannels){
          const source=n.modulation[channel];
          if(source!==undefined&&source!==id)modulation[channel]=shift(source,0);
        }
        if(Object.keys(modulation).length)next.modulation=modulation;
        else delete next.modulation;
      }
      return next;
    })};
}

// Compile the graph to a cubic once per edit, outside the stroke loop.
export function resolveCurve(graph:Graph,source:number,size:ResponseCurve,opacity:ResponseCurve){
  const cache:ResponseCurve[]=[linear,size,opacity];
  function resolve(id:number):ResponseCurve{
    if(cache[id])return cache[id];
    const node=graph.nodes[id-3];
    return cache[id]=node.kind==='curve'?node.curve:node.kind!=='mix'?linear:
      mixCurves(resolve(node.inputs[0]),resolve(node.inputs[1]),node.percent/100);
  }
  return resolve(source);
}

export function useOutputCurve(preset:string,erase=false,alpha=false){
  const {graph}=useGraph(preset,erase);
  const source=graph.outputs[alpha?1:0];
  const size=usePressureCurve(preset,erase);
  const opacity=usePressureCurve(preset,erase,true);
  const curve=useMemo(()=>resolveCurve(graph,source,size.curve,opacity.curve),
    [size.curve,opacity.curve,graph,source]);
  const tip=(id?:number)=>id===undefined?undefined:graph.nodes[id-3];
  const primary=tip(graph.stamp);
  const first=tip(graph.overlays?.[0]);
  const second=tip(graph.overlays?.[1]);
  const third=tip(graph.overlays?.[2]);
  const media=useStampMedia(primary?.media);
  const media1=useStampMedia(first?.media);
  const media2=useStampMedia(second?.media);
  const media3=useStampMedia(third?.media);
  const programs=useMemo(()=>{
    const inputs=[linear,size.curve,opacity.curve];
    const sizeCode=compileProgram(graph,graph.outputs[0],inputs);
    const inkCode=compileProgram(graph,graph.outputs[1],inputs);
    const compileChannel=(id:number)=>compileProgram(graph,id,inputs)??[
      {kind:'curve' as const,curve:resolveCurve(graph,id,size.curve,opacity.curve)}
    ];
    const shapeCode=graph.shape===undefined||erase?undefined:compileChannel(graph.shape);
    const sizeOnly=isSmudge(preset)&&
      graph.outputs[1]===2&&!opacity.enabled&&(size.enabled||graph.outputs[0]!==1);
    function compileStamp(node?:BrushNode,data?:StampMedia):Stamp|undefined{
      if(node?.kind!=='stamp'||!data)return;
      const result:Stamp={...data,speed:node.speed??1,spacing:node.spacing??85,weight:(node.weight??100)/100};
      if(node.weightInput!==undefined)result.weightCode=compileChannel(node.weightInput);
      for(const channel of stampChannels){
        const id=node.modulation?.[channel];
        if(id!==undefined)(result.modulation??={})[channel]=compileChannel(id);
      }
      return result;
    }
    const stamp=compileStamp(primary,media);
    if(stamp&&graph.overlays?.length){
      const overlays=[compileStamp(first,media1),compileStamp(second,media2),compileStamp(third,media3)]
        .filter((entry):entry is Stamp=>entry!==undefined);
      if(overlays.length)stamp.overlays=overlays;
    }
    return sizeCode||inkCode||shapeCode||sizeOnly||stamp?{stamp,shapeCode,sizeCode,inkCode,originalInk:sizeOnly}:undefined;
  },[graph,size.curve,opacity.curve,size.enabled,opacity.enabled,preset,erase,
    primary,first,second,third,media,media1,media2,media3]);
  return {curve,programs,enabled:!!programs||source!==2||opacity.enabled};
}
