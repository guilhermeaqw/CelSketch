import { useHarmonyStore as store } from '../../store/useHarmonyStore';

export function magnify(factor:number){
    const s=store.getState();
    const {zoom,panX,panY}=s;
    s.setZoom(zoom*factor);
    const actual=store.getState().zoom/zoom;
    s.setPan(panX*actual,panY*actual);
  }
export function fit(box:{x:number;y:number;w:number;h:number},vw:number,vh:number,viewMatrix:()=>DOMMatrix){
    const s=store.getState();
    const {rotation,zoom,panX,panY}=s;
    const a=rotation*Math.PI/180,c=Math.abs(Math.cos(a)),d=Math.abs(Math.sin(a));
    s.setZoom(.94*Math.min(vw/(box.w*c+box.h*d),vh/(box.h*c+box.w*d)));
    const p=viewMatrix().transformPoint({x:box.x+box.w/2,y:box.y+box.h/2});
    s.setPan(panX-p.x,panY-p.y);
  }
