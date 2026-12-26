import type { PostProcessSettings } from '../types/postProcess';
import type { Rect } from '../tiles/grid';

const unit = (v:number) => Math.max(0, Math.min(1, v));
const px = (v:number) => Math.max(1, Math.round(v));
// Size is already in render pixels, including previews smaller than the UI minimum.
const sizeOf = (p:PostProcessSettings) => Math.min(96, px(p.creativeSize ?? 24));
const active = (p:PostProcessSettings) =>
  p.enabled && (p.creativeAmount ?? 100)>0 ? p.creativeStyle ?? 0 : 0;

export function creativeReach(pp:PostProcessSettings):number {
  const s = sizeOf(pp);
  switch(active(pp)){
    case 1: return px(s/8);
    case 2: case 6: case 7: return s;
    case 4: return s-1;
    case 8: return px(s/16);
    case 10: return px(s/5);
    case 12: return px(s/10);
    default: return 0;
  }
}

function noise(x:number,y:number,seed:number){
  let h = Math.imul(x,0x9e3779b1) ^ Math.imul(y,0x85ebca6b) ^ seed;
  h = Math.imul(h ^ (h>>>16),0x7feb352d);
  h = Math.imul(h ^ (h>>>15),0x846ca68b);
  return ((h ^ (h>>>16))>>>0)/4294967296;
}

type Pixels = Uint8ClampedArray;
function lum(a:Pixels,i:number){
  return (54*a[i]+183*a[i+1]+19*a[i+2])/256;
}

function blend(d:Pixels,i:number,t:number,r:number,g:number,b:number){
  d[i] += (r-d[i])*t;
  d[i+1] += (g-d[i+1])*t;
  d[i+2] += (b-d[i+2])*t;
}

// Each disjoint run is read completely before writing. Seven low bits store
// original order for equal luminance, even when only part of a run is dirty.
function sortRuns(a:Pixels,w:number,ox:number,oy:number,r:Rect,s:number,
                  dir:number,density:number,seed:number,t:number){
  const vertical = dir%2===1;
  const first = vertical?r.y:r.x, end = first+(vertical?r.height:r.width);
  const line = vertical?r.x:r.y, stop = line+(vertical?r.width:r.height);
  const limit = vertical?oy+a.length/(4*w):ox+w;
  const stride = vertical?4*w:4;
  const keys = new Uint32Array(s), colors = new Uint8Array(4*s);
  const slots = new Int32Array(s);
  const views = Array.from({length:s+1},(_,n)=>keys.subarray(0,n));
  for(let v=line;v<stop;v++){
    for(let u=first-first%s;u<end;u+=s){
      if(noise(u,Math.floor(v/px(s/6)),seed)>=density) continue;
      const base = 4*(vertical?(u-oy)*w+v-ox:(v-oy)*w+u-ox);
      let n=0;
      for(let k=0;k<Math.min(s,limit-u);k++){
        const i=base+k*stride;
        if(!a[i+3]) continue;
        slots[n]=i;
        const l=lum(a,i)*256;
        keys[n]=(dir<2?l:65280-l)*128+n;
        colors[4*n]=a[i]; colors[4*n+1]=a[i+1]; colors[4*n+2]=a[i+2];
        n++;
      }
      if(n<2) continue;
      views[n].sort();
      for(let k=0;k<n;k++){
        const j=(keys[k]&127)*4;
        blend(a,slots[k],t,colors[j],colors[j+1],colors[j+2]);
      }
    }
  }
}

export function applyCreative(ctx:CanvasRenderingContext2D,pp:PostProcessSettings,r:Rect){
  const style=active(pp);
  if(!Number.isInteger(style)||style<1||style>12||r.width<=0||r.height<=0) return;
  const {width:W,height:H}=ctx.canvas;
  const left=Math.max(0,Math.floor(r.x)), top=Math.max(0,Math.floor(r.y));
  const right=Math.min(W,Math.ceil(r.x+r.width)), bottom=Math.min(H,Math.ceil(r.y+r.height));
  const width=right-left, height=bottom-top;
  if(!(width>0&&height>0)) return;
  const s=sizeOf(pp), h=creativeReach(pp), dir=(pp.creativeDirection??0)&3;
  const t=unit((pp.creativeAmount??100)/100), density=unit((pp.creativeDensity??70)/100);
  const seed=pp.glitchSeed??1;
  if((style===4&&(s===1||!density))||(!density&&(style===2||style===6))) return;
  const vertical=dir%2===1, sign=dir<2?1:-1;
  const along=style===2||style===4||style===6||style===7||style===12;
  const hx=along&&vertical?0:h, hy=along&&!vertical?0:h;
  const ox=Math.max(0,left-hx), oy=Math.max(0,top-hy);
  const w=Math.min(W,right+hx)-ox, rows=Math.min(H,bottom+hy)-oy;
  const img=ctx.getImageData(ox,oy,w,rows), a=img.data;
  if(style===4){
    sortRuns(a,w,ox,oy,{x:left,y:top,width,height},s,dir,density,seed,t);
    ctx.putImageData(img,ox,oy,left-ox,top-oy,width,height);
    return;
  }

  // Point operations reuse the readback. Spatial effects keep it immutable.
  const out=h?ctx.createImageData(width,height):img, d=out.data;
  const A=pp.creativeColorA??0xff2050, B=pp.creativeColorB??0x00eaff;
  const ar=A>>>16&255, ag=A>>>8&255, ab=A&255;
  const br=B>>>16&255, bg=B>>>8&255, bb=B&255;
  const pitch=Math.max(2,px(s/6)), cell=px(s/3), stride=4*w;
  const step=(vertical?stride:4)*sign, extent=vertical?H:W;
  let o=0;
  for(let y=top;y<bottom;y++){
    let i=((y-oy)*w+left-ox)*4;
    for(let x=left;x<right;x++,i+=4,o+=4){
      const R=a[i], G=a[i+1], C=a[i+2], alpha=a[i+3];
      if(h){ d[o]=R; d[o+1]=G; d[o+2]=C; d[o+3]=alpha; }
      if(!alpha) continue;
      const L=lum(a,i), u=vertical?y:x, v=vertical?x:y;
      const back=sign>0?u:extent-1-u, front=extent-1-back;
      switch(style){
        case 1: case 8: case 10: {
          const l=i-Math.min(h,x)*4, f=i+Math.min(h,W-1-x)*4;
          const up=i-Math.min(h,y)*stride, down=i+Math.min(h,H-1-y)*stride;
          if(style===10){
            // Bilateral wash with soft pigment bands and paper granulation.
            let sum=1, rr=R, gg=G, b=C;
            for(let k=0;k<4;k++){
              const j=k===0?l:k===1?f:k===2?up:down;
              const diff=lum(a,j)-L;
              const weight=(a[j+3]/255)*(1+3*density)/(1+diff*diff/1800);
              rr+=a[j]*weight; gg+=a[j+1]*weight; b+=a[j+2]*weight; sum+=weight;
            }
            const grain=(noise(x,y,seed)-.5)*12;
            const wash=(Math.round(L/28)*28-L)*density*.55+grain+14;
            blend(d,o,t,.94*rr/sum+wash,.94*gg/sum+wash,.94*b/sum+wash);
            break;
          }
          const edge=Math.abs(lum(a,l)-lum(a,f))+Math.abs(lum(a,up)-lum(a,down))
            +Math.abs(a[l+3]-a[f+3])+Math.abs(a[up+3]-a[down+3]);
          if(style===1){
            const glow=unit(edge*(.006+.012*density))*(.88+.12*noise(0,0,seed)), k=L/255;
            const hot=k*k*.55+glow*(1-k), cold=k*.55+glow*k;
            blend(d,o,t,R*.18+ar*hot+br*cold,G*.18+ag*hot+bg*cold,C*.18+ab*hot+bb*cold);
          }else{
            const hatch=(u+sign*v)%pitch===0;
            const tone=L<54?0:L<168&&hatch?40:L<128?188:255;
            const ink=tone*(1-unit((edge-16)*(.012+.025*density)));
            blend(d,o,t,ink,ink,ink);
          }
          break;
        }
        case 2: case 6: {
          const block=style===2;
          const band=Math.floor(v/(block?cell:pitch));
          const id=block?Math.floor(u/s):0;
          if(noise(id,band,seed)>=density) break;
          const shift=px(s*(.15+.85*noise(id,band,seed+31)));
          const j=i-step*Math.min(back,shift);
          if(!a[j+3]) break;
          if(block){
            const residual=(L-lum(a,j))*.22;
            blend(d,o,t,Math.round(a[j]/24)*24+residual,a[j+1]+residual,Math.round(a[j+2]/32)*32+residual);
          }else{
            const z=noise(u,v,seed), tint=z<.5;
            const k=.18+z*.34;
            blend(d,o,t,a[j]*(1-k)+(tint?ar:br)*k,G*(1-k)+(tint?ag:bg)*k,a[j+2]*(1-k)+(tint?ab:bb)*k);
          }
          break;
        }
        case 3: {
          const mask=Math.floor(u/px(s/18))%3;
          const scan=(v+seed)%pitch===0?1-.48*density:1.08;
          const dim=1-.32*density;
          blend(d,o,t,R*scan*(mask===0?1:dim),G*scan*(mask===1?1:dim),C*scan*(mask===2?1:dim));
          break;
        }
        case 5: {
          const wave=((v+seed+Math.floor(u/6))*sign%s+s)%s/s;
          const light=(.22+L/190)*(v%pitch===0?1-.7*density:1);
          const k=Math.abs(2*wave-1);
          blend(d,o,t,(ar+(br-ar)*k)*light,(ag+(bg-ag)*k)*light,(ab+(bb-ab)*k)*light);
          break;
        }
        case 7: {
          const gap=px(s*(.75+.25*noise(0,0,seed)));
          const j=i-step*Math.min(back,gap), k=i-step*Math.min(back,px(gap/2));
          const far=a[j+3]/255*.34*density, near=a[k+3]/255*.46;
          const keep=1-far-near;
          blend(d,o,t,R*keep+far*(a[j]+ar)*.5+near*(a[k]+br)*.5,
            G*keep+far*(a[j+1]+ag)*.5+near*(a[k+1]+bg)*.5,
            C*keep+far*(a[j+2]+ab)*.5+near*(a[k+2]+bb)*.5);
          break;
        }
        case 9: {
          const dx=((u+Math.floor(v/cell)%2*Math.floor(cell/2))%cell+.5)/cell-.5;
          const dy=(v%cell+.5)/cell-.5;
          const dot=unit(.5+cell*((1-L/255)*(.24+.22*density)-dx*dx-dy*dy));
          const paper=255*(1-dot);
          blend(d,o,t,paper+R*.32*dot,paper+G*.32*dot,paper+C*.32*dot);
          break;
        }
        case 11: {
          const k=L/255, curve=16+226*k*k*(3-2*k);
          const tone=curve+(noise(x,y,seed)-.5)*density*9;
          const warmth=(k-.46)*density*76;
          blend(d,o,t,tone+.86*(R-L)+warmth,tone+.86*(G-L)+4,tone+.86*(C-L)-warmth);
          break;
        }
        case 12: {
          const j=i-step*Math.min(back,h), k=i+step*Math.min(front,h);
          const grain=(noise(x,y,seed)-.5)*density*48+8;
          const red=a[j+3]?a[j]:R, blue=a[k+3]?a[k+2]:C;
          blend(d,o,t,.55*R+.42*red+grain+9,.91*G+grain,.5*C+.36*blue+grain+5);
          break;
        }
      }
    }
  }
  ctx.putImageData(out,left,top);
}
