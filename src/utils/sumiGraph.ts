import type { BrushNode, Graph } from '../store/pressureCurves';
import { linear } from './responseCurve';

// Sources 0–2 are raw pressure and the two editable preset curves.
export function sumiGraph():Graph {
  const nodes:BrushNode[]=[];
  function curve(name:string,a:number,b:number){
    return nodes.push({kind:'curve',name,inputs:[0,0],percent:50,curve:[a,b]})+2;
  }
  function blend(name:string,a:number,b:number,percent:number){
    return nodes.push({kind:'mix',name,inputs:[a,b],percent,curve:linear})+2;
  }
  const fan=curve('Abertura',1,1);
  const spring=curve('Elasticidade',.95,.66);
  const body=curve('Corpo',.68,.99);
  const tip=curve('Ponta',.12,.95);
  const wash=curve('Aguada',.04,.22);
  const black=curve('Preto profundo',0,.03);
  const veil=curve('Véu',.25,.38);
  const edge=curve('Borda seca',0,.83);
  const light=blend('Toque leve',fan,spring,28);
  const mid=blend('Pressão média',body,tip,32);
  const dry=blend('Tinta diluída',wash,veil,19);
  const dark=blend('Carga de tinta',black,edge,14);
  const spread=blend('Expansão',light,mid,29);
  const density=blend('Densidade',dry,dark,65);
  const link=blend('Transição',mid,dry,55);
  const balance=blend('Equilíbrio',link,0,22);
  const size=blend('Largura',spread,1,14);
  const ink=blend('Pigmento',density,2,9);
  return {nodes,outputs:[blend('Perfil da ponta',size,balance,10),blend('Intensidade',ink,balance,9)]};
}

// Positions follow evaluation order, with the two final branches meeting at the right.
export const sumiPositions=[
  [20,620],[895,10],[895,1220],[2050,623],
  ...Array.from({length:8},(_,i)=>[255,30+i*180]),
  ...Array.from({length:4},(_,i)=>[563,105+i*360]),
  [895,295],[895,957],[895,627],[1185,627],
  [1475,295],[1475,957],[1765,410],[1765,840]
].map(([x,y])=>({x,y}));
