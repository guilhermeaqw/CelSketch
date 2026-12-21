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
  // Direct outputs already use response curves. Avoid allocating a program
  // that would be discarded at the end of compilation.
  if(id<3)return undefined;
  const root=graph.nodes[id-3];
  if(root.kind==='curve'||root.kind==='stamp')return undefined;
  const code:Program=[], slots:number[]=[];
  let procedural=false;
  function emit(i:number):number{
    const slot=slots[i];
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
    slots[i]=code.length-1;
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
// Programs are immutable stroke data. Resolve the operation names once, including
// for programs restored from JSON. Keep execution details out of project files.
// Plain const object, not a TS enum: unit tests import the stage handlers
// through Node type-stripping, which cannot parse enum syntax. Same values.
const Op = { Curve: 0, Time: 1, Noise: 2, Random: 3, Mix: 4, Add: 5, Subtract: 6, Difference: 7, Min: 8, Max: 9, Multiply: 10 } as const;
type Op = typeof Op[keyof typeof Op];
const mathOps:Record<Operation,Op>={
  add:Op.Add,subtract:Op.Subtract,difference:Op.Difference,min:Op.Min,max:Op.Max,multiply:Op.Multiply
};
function opcode(n:Instruction){
  switch(n.kind){
    case 'curve': return Op.Curve;
    case 'time': return Op.Time;
    case 'noise': return Op.Noise;
    case 'random': return Op.Random;
    case 'mix': return Op.Mix;
    case 'math': return mathOps[n.op] ?? Op.Multiply;
  }
}
const scratch=new WeakMap<Program,{values:Float64Array;ops:Uint8Array}>();
export function evaluate(code:Program,p:number,x:number,y:number,seed:number,elapsedMs=0){
  let state=scratch.get(code);
  if(!state || state.values.length!==code.length){
    const buffer=new ArrayBuffer(code.length*9);
    const values=new Float64Array(buffer,0,code.length);
    const ops=new Uint8Array(buffer,values.byteLength);
    for(let i=0;i<code.length;i++)ops[i]=opcode(code[i]);
    state={values,ops};
    scratch.set(code,state);
  }
  const {values,ops}=state;
  for(let i=0;i<code.length;i++){
    const op=ops[i];
    if(op>=Op.Mix){
      const n=code[i] as Extract<Instruction,{a:number}>;
      const a=values[n.a],b=values[n.b];
      switch(op){
        case Op.Mix: values[i]=mix(a,b,n.weight);break;
        case Op.Add: values[i]=Math.min(1,a+b);break;
        case Op.Subtract: values[i]=Math.max(0,a-b);break;
        case Op.Difference: values[i]=Math.abs(a-b);break;
        case Op.Min: values[i]=Math.min(a,b);break;
        case Op.Max: values[i]=Math.max(a,b);break;
        default: values[i]=a*b;
      }
      continue;
    }
    switch(op){
      case Op.Curve:{
        const n=code[i] as Extract<Instruction,{kind:'curve'}>;
        values[i]=response(p,n.curve);
        break;
      }
      case Op.Time:{
        const n=code[i] as Extract<Instruction,{kind:'time'}>;
        const phase=(elapsedMs*n.frequency/1000)%1;
        const wave=n.wave==='ramp'?phase:n.wave==='triangle'?1-Math.abs(2*phase-1):
          n.wave==='pulse'?(phase<.5?1:0):.5+.5*Math.cos(2*Math.PI*phase);
        values[i]=1-n.amount*(1-wave);
        break;
      }
      case Op.Noise:
      case Op.Random:{
        const n=code[i] as Extract<Instruction,{scale:number}>;
        const v=sample(x/n.scale,y/n.scale,n.seed+seed,op===Op.Noise);
        values[i]=1-n.amount*(1-v);
        break;
      }
    }
  }
  return values[code.length-1];
}
