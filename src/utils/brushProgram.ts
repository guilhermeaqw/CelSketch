import { response, type ResponseCurve } from './responseCurve';
import type { Graph } from '../store/pressureCurves';

export const operations = {multiply:'Multiplicar',add:'Somar',subtract:'Subtrair',min:'Mínimo',max:'Máximo',difference:'Diferença'};
export type Operation=keyof typeof operations;
type Instruction =
  | {kind:'time';wave:'sine'|'triangle'|'ramp'|'pulse';frequency:number;amount:number}
  | {kind:'curve';curve:ResponseCurve}
  | {kind:'noise'|'random';scale:number;amount:number;seed:number}
  | {kind:'math'|'mix';a:number;b:number;op:Operation;weight:number};
export type Program=Instruction[];

// Each reachable branch runs once, even when multiple inputs share it.
export function compileProgram(graph:Graph,id:number,inputs:ResponseCurve[]):Program|undefined{
  const code:Program=[], slots=new Map<number,number>();
  let procedural=false;
  function emit(i:number):number{
    const slot=slots.get(i);
    if(slot!==undefined)return slot;
    const node=graph.nodes[i-3];
    if(i<3||node.kind==='curve')code.push({kind:'curve',curve:i<3?inputs[i]:node.curve});
    else if(node.kind==='stamp')code.push({kind:'curve',curve:inputs[0]});
    else if(node.kind==='time'){
      procedural=true;
      code.push({kind:'time',wave:node.wave??'sine',frequency:node.frequency??2,amount:node.percent/100});
    }
    else if(node.kind==='noise'||node.kind==='random'){
      procedural=true;
      code.push({kind:node.kind,scale:node.scale??24,amount:node.percent/100,seed:node.seed??1});
    }else{
      if(node.kind==='math')procedural=true;
      const a=emit(node.inputs[0]),b=emit(node.inputs[1]);
      code.push({kind:node.kind,a,b,op:node.op??'multiply',weight:node.percent/100});
    }
    slots.set(i,code.length-1);
    return code.length-1;
  }
  emit(id);
  return procedural?code:undefined;
}

function hash(x:number,y:number,seed:number){
  let h=Math.imul(x,374761393)^Math.imul(y,668265263)^Math.imul(seed,1274126177);
  h=Math.imul(h^(h>>>13),1274126177);
  return ((h^(h>>>16))>>>0)/4294967296;
}
const smooth=(t:number)=>t*t*(3-2*t);
const mix=(a:number,b:number,t:number)=>a+(b-a)*t;
function sample(x:number,y:number,seed:number,continuous:boolean){
  const i=Math.floor(x),j=Math.floor(y);
  const v=hash(i,j,seed);
  if(!continuous)return v;
  const u=smooth(x-i);
  return mix(mix(v,hash(i+1,j,seed),u),mix(hash(i,j+1,seed),hash(i+1,j+1,seed),u),smooth(y-j));
}
const scratch=new WeakMap<Program,Float64Array>();
export function evaluate(code:Program,p:number,x:number,y:number,seed:number,elapsedMs=0){
  let values=scratch.get(code);
  if(!values){values=new Float64Array(code.length);scratch.set(code,values)}
  for(let i=0;i<code.length;i++){
    const n=code[i];
    if(n.kind==='curve')values[i]=response(p,n.curve);
    else if(n.kind==='time'){
      const phase=(elapsedMs*n.frequency/1000)%1;
      const wave=n.wave==='ramp'?phase:n.wave==='triangle'?1-Math.abs(2*phase-1):
        n.wave==='pulse'?(phase<.5?1:0):.5+.5*Math.cos(2*Math.PI*phase);
      values[i]=1-n.amount*(1-wave);
    }
    else if('scale' in n){
      const v=sample(x/n.scale,y/n.scale,n.seed+seed,n.kind==='noise');
      values[i]=1-n.amount*(1-v);
    }else{
      const a=values[n.a],b=values[n.b];
      values[i]=n.kind==='mix'?mix(a,b,n.weight):
        n.op==='add'?Math.min(1,a+b):n.op==='subtract'?Math.max(0,a-b):
        n.op==='difference'?Math.abs(a-b):n.op==='min'?Math.min(a,b):
        n.op==='max'?Math.max(a,b):a*b;
    }
  }
  return values[code.length-1];
}
