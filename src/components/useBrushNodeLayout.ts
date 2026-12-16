import { useState } from 'react';
import type { BrushPresetId, Point } from '../types/harmony';
import type { BrushNode } from '../store/pressureCurves';
import { preference, remember } from '../store/illustration';
import { dryGraph,dryPreset } from '../utils/dryBrushes';
import { sumiPositions } from '../utils/sumiGraph';

const key='brushNodes.positions.v1';
const initial=[{x:22,y:185},{x:245,y:22},{x:245,y:263},{x:574,y:120},{x:574,y:343}];
const widths=[148,244,244,230,230];
function load(){
  const positions=preference(key,initial);
  if(Array.isArray(positions)&&positions.length===4){
    if(positions.every((p,i)=>p?.x===initial[i].x&&p?.y===(i===3?157:initial[i].y)))return initial;
    const free=[initial[4],{x:15,y:350},{x:15,y:10},{x:580,y:10}].find(q=>
      positions.every((p,i)=>p&&(p.x+widths[i]<q.x||p.x>q.x+230||p.y+[80,210,240,190][i]<q.y||p.y>q.y+158)));
    if(!free)return initial;
    positions.push(free);
  }
  return Array.isArray(positions)&&positions.length===5&&positions.every((p,i)=>p&&
    Number.isFinite(p.x)&&Number.isFinite(p.y)&&p.x>=0&&p.y>=0&&p.x+widths[i]<=830&&p.y<=(i===4?360:320))?positions:initial;
}

export function wire(a:Point,b:Point){
  if(a.x>b.x && a.y-b.y>130){
    const y=a.y-39;
    return 'M'+a.x+' '+a.y+' q20 0 20 -16 V'+(y+12)+' q0 -12 -12 -12 H'+(b.x-10)+' q-12 0 -12 -12 V'+(b.y+12)+' q0 -12 22 -12';
  }
  const reach=Math.max(52,Math.abs(b.x-a.x)/2);
  return 'M'+a.x+' '+a.y+' C'+(a.x+reach)+' '+a.y+' '+(b.x-reach)+' '+b.y+' '+b.x+' '+b.y;
}

export function useBrushNodeLayout(preset: BrushPresetId, id: string, nodes: BrushNode[]) {
  const width=(i:number)=>widths[i]??230;
  const height=(i:number,list=nodes)=>{
    if(i===3)return 250+30*Math.max(0,Math.min(4,list.filter(n=>n.kind==='stamp').length)-1);
    return [80,210,240][i]??(list[i-4]?.kind==='stamp'?380:175);
  };
  // Keep saved layouts usable when a stamp gains extra rows.
  function separate(points:Point[],list=nodes){
    if(!list.some(n=>n.kind==='stamp'))return points;
    const placed:Point[]=[];
    points.forEach(({x,y},i)=>{
      for(;;){
        const hit=placed.findIndex((p,j)=>x<p.x+width(j)+32&&x+width(i)+32>p.x&&
          y<p.y+height(j,list)+16&&y+height(i,list)+16>p.y);
        if(hit<0)break;
        y=placed[hit].y+height(hit,list)+16;
      }
      placed.push({x,y});
    });
    return placed;
  }
  const layoutKey='graphPositions.'+id;
  const dry=dryPreset(preset);
  const factory=useState(()=>dry?dryGraph(dry):undefined)[0];
  const layout=(count:number)=>factory&&count===factory.graph.nodes.length?factory.positions:preset==='node_sumi'&&count===20?sumiPositions:Array.from({length:count+4},(_,i)=>initial[i]??{
    x:20+((i-5)%3)*272,y:540+Math.floor((i-5)/3)*200
  });
  const [pos,setPos]=useState(()=>{
    const saved=preference(layoutKey,load());
    return separate(Array.isArray(saved)&&saved.length===nodes.length+4&&saved.every(p=>p&&Number.isFinite(p.x)&&Number.isFinite(p.y))?saved:layout(nodes.length));
  });
  function position(next:Point[]){
    setPos(next);
    remember(layoutKey,next);
  }

  return { pos, setPos, position, layout, separate, width, height };
}
