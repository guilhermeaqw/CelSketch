import {useStampMedia} from '../utils/stampLibrary';
import {dryGraph,dryPreset} from '../utils/dryBrushes';
import { isSmudge } from '../utils/brushCatalog';
import { compileProgram, operations, type Operation } from '../utils/brushProgram';
import { sumiGraph } from '../utils/sumiGraph';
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

type Pair=[number,number];
export type BrushNode={name?:string;kind:'mix'|'curve'|'noise'|'random'|'math'|'time'|'stamp';media?:string;spacing?:number;speed?:number;wave?:'sine'|'triangle'|'ramp'|'pulse';frequency?:number;op?:Operation;scale?:number;seed?:number;inputs:Pair;percent:number;curve:ResponseCurve};
export type Graph={stamp?:number;shape?:number;outputs:Pair;nodes:BrushNode[]};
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
  }
  return false;
}

function valid(g:Graph){
  const pair=(p:Pair)=>Array.isArray(p)&&p.length===2&&p.every(i=>Number.isInteger(i)&&i>=0&&i<3+g.nodes.length);
  return g&&Array.isArray(g.nodes)&&pair(g.outputs)&&(g.shape===undefined||pair([g.shape,0]))&&g.nodes.every(n=>n&&
    ['mix','curve','math','noise','random','time','stamp'].includes(n.kind)&&
    (n.speed===undefined||Number.isFinite(n.speed)&&n.speed>=.1&&n.speed<=4)&&
    (n.spacing===undefined||Number.isFinite(n.spacing)&&n.spacing>=10&&n.spacing<=200)&&
    (n.wave===undefined||['sine','triangle','ramp','pulse'].includes(n.wave))&&
    (n.frequency===undefined||Number.isFinite(n.frequency)&&n.frequency>=.1&&n.frequency<=12)&&
    (n.op===undefined||Object.prototype.hasOwnProperty.call(operations,n.op))&&
    (n.scale===undefined||Number.isFinite(n.scale)&&n.scale>=1&&n.scale<=256)&&
    (n.seed===undefined||Number.isInteger(n.seed))&&pair(n.inputs)&&Number.isFinite(n.percent)&&n.percent>=0&&n.percent<=100&&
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
    remember(graphKey,graphs.getState());
  }
  return {graph,save,id};
}

export function removeNode(graph:Graph,id:number):Graph{
  const remap=(p:Pair):Pair=>{
    const shift=(x:number,fallback:number)=>x===id?fallback:x>id?x-1:x;
    return [shift(p[0],1),shift(p[1],2)];
  };
  return {stamp:graph.stamp===undefined||graph.stamp===id?undefined:remap([graph.stamp,0])[0],shape:graph.shape===undefined?undefined:remap([graph.shape,0])[0],outputs:remap(graph.outputs),nodes:graph.nodes.filter((_,i)=>i+3!==id)
    .map(n=>({...n,inputs:remap(n.inputs)}))};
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
  const active=graph.nodes[(graph.stamp??0)-3];
  const stampNode=active?.kind==='stamp'?active:undefined;
  const media=useStampMedia(stampNode?.media);
  const programs=useMemo(()=>{
    const inputs=[linear,size.curve,opacity.curve];
    const sizeCode=compileProgram(graph,graph.outputs[0],inputs);
    const inkCode=compileProgram(graph,graph.outputs[1],inputs);
    const shapeCode=graph.shape===undefined||erase?undefined:compileProgram(graph,graph.shape,inputs)??[{kind:'curve' as const,curve:resolveCurve(graph,graph.shape,size.curve,opacity.curve)}];
    const sizeOnly=isSmudge(preset)&&
      graph.outputs[1]===2&&!opacity.enabled&&(size.enabled||graph.outputs[0]!==1);
    const stamp=media&&stampNode?{...media,speed:stampNode.speed??1,spacing:stampNode.spacing??85}:undefined;
    return sizeCode||inkCode||shapeCode||sizeOnly||stamp?{stamp,shapeCode,sizeCode,inkCode,originalInk:sizeOnly}:undefined;
  },[graph,size.curve,opacity.curve,size.enabled,opacity.enabled,preset,erase,media,stampNode]);
  return {curve,programs,enabled:!!programs||source!==2||opacity.enabled};
}
