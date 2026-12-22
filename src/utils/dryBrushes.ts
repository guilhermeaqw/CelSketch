import type { BrushNode, Graph } from '../store/pressureCurves';
import { linear } from './responseCurve';

export const dryIds=['node_kuro','node_mina','node_trama'] as const;
export function dryPreset(id:string){if(id==='fio_ink')return id;return dryIds.find(p=>id===p)}
export function dryGraph(preset:typeof dryIds[number] | 'fio_ink'){
  const ink=preset==='node_kuro', pencil=preset==='node_mina';
  const nodes:BrushNode[]=[];
  const positions=[{x:0,y:520},{x:307,y:0},{x:307,y:1020},{x:2120,y:490}];
  function put(x:number,y:number,name:string,data:Pick<BrushNode,'kind'>&Partial<BrushNode>){
    positions.push({x,y});
    return nodes.push({inputs:[0,0],curve:linear,percent:50,...data,name})+2;
  }
  function mix(x:number,y:number,label:string,a:number,b:number,percent:number){
    return put(x,y,label,{kind:'mix',inputs:[a,b],percent});
  }
  function math(x:number,y:number,label:string,a:number,b:number,op:BrushNode['op']='multiply'){
    return put(x,y,label,{kind:'math',op,inputs:[a,b]});
  }
  if (preset==='fio_ink') {
    // Direct pressure response keeps slow corners stable at a fixed load.
    const fine=put(635,235,'Fio fino',{kind:'curve',curve:[.08,.25]});
    const flex=put(635,600,'Flexão da pena',{kind:'curve',curve:[.21,.88]});
    const weight=mix(1130,420,'Peso do contorno',fine,flex,48);
    const graph:Graph={nodes,outputs:[mix(1580,300,'Largura da pena',weight,1,20),2]};
    return {positions,graph};
  }
  const taper=put(307,245,ink?'Ponta fina':pencil?'Toque leve':'Comprimento',
    {kind:'curve',curve:ink?[.07,.6]:pencil?[.56,.91]:[.8,1]});
  const grain=put(307,440,ink?'Fibra do papel':pencil?'Dente do papel':'Vão entre linhas',
    {kind:'noise',percent:ink?5:pencil?43:28,scale:ink?9:pencil?4:32,seed:19});
  const fleck=put(307,630,ink?'Variação da pena':pencil?'Pó de grafite':'Falhas de tinta',
    {kind:'random',percent:ink?3:pencil?64:28,scale:pencil?2:5,seed:41});
  const tone=put(307,825,ink?'Preto cheio':pencil?'Valor tonal':'Peso da linha',
    {kind:'curve',curve:ink?[1,1]:pencil?[.23,.87]:[.96,.97]});
  const rhythm=put(628,492,ink?'Flexão':pencil?'Atrito':'Pulso',
    {kind:'time',wave:pencil?'triangle':'sine',percent:ink?4:pencil?18:72,frequency:ink?1.6:pencil?6:2.4});
  const width=mix(635,100,'Perfil',taper,1,ink?28:21);
  const texture=math(635,745,'Textura',grain,fleck);
  const load=mix(635,985,'Carga',tone,2,ink?6:17);
  const motion=mix(935,315,'Ritmo',rhythm,grain,ink?39:pencil?70:19);
  const edge=math(935,76,'Borda',width,grain);
  const deposit=math(935,872,'Depósito',load,texture);
  const detail=math(935,612,'Microvariação',grain,fleck,'min');
  const breadth=math(1240,159,'Abertura',edge,motion);
  const shape=mix(1240,505,'Inclinação',motion,detail,pencil?62:22);
  const flow=mix(1240,886,'Fluxo',deposit,load,pencil?16:52);
  const weight=mix(1550,210,'Espessura',breadth,width,ink?44:20);
  const alpha=ink?math(1550,870,'Nanquim',flow,detail,'max'):
    math(1550,870,'Cobertura',flow,rhythm);
  const finalWidth=mix(1840,276,'Largura',weight,0,ink?9:5);
  const finalInk=mix(1840,780,'Intensidade',alpha,deposit,ink?5:19);
  const graph:Graph={nodes,outputs:[finalWidth,finalInk]};
  if(!ink)graph.shape=shape;
  else graph.outputs[0]=math(1840,50,'Flexão final',finalWidth,shape);
  return {positions,graph};
}
