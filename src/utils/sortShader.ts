import {createProgram} from './postProgram';
import type {PostProcessSettings} from '../types/postProcess';
import type {Rect} from '../tiles/grid';

// One point per source pixel. Find its stable luminance rank in its own
// run and scatter to the corresponding non-transparent destination slot.
const vertex=`#version 300 es
precision highp int;
precision highp float;
uniform highp sampler2D image;
uniform ivec3 params;
uniform ivec3 region;
uniform vec2 controls;
out vec4 pixel;
ivec2 size;
bool vertical;
float rand(int x,int y,int seed){
  uint a=uint(x)*0x9e3779b1u ^ uint(y)*0x85ebca6bu ^ uint(seed);
  a=(a^(a>>16u))*0x7feb352du;
  a=(a^(a>>15u))*0x846ca68bu;
  return float(a^(a>>16u))/4294967296.;
}
ivec2 coord(int u,int v){return vertical?ivec2(v,size.y-1-u):ivec2(u,size.y-1-v);}
vec4 readAt(int u,int v){return texelFetch(image,coord(u,v),0);}
float key(vec4 p){return dot(floor(p.rgb*255.+.5),vec3(54.,183.,19.));}
void main(){
  size=textureSize(image,0);
  int s=params.x,dir=params.y;
  vertical=dir%2==1;
  int u=region.x+gl_VertexID%region.z, v=region.y+gl_VertexID/region.z;
  int start=u-u%s, end=min(start+s,vertical?size.y:size.x);
  pixel=readAt(u,v);
  if(pixel.a>0. && rand(start,v/max(1,(s+3)/6),params.z)<controls.y){
    int rank=0;
    float value=key(pixel);
    bool gaps=false;
    for(int i=start;i<end;i++){
      vec4 other=readAt(i,v);
      if(other.a==0.){gaps=true;continue;}
      float l=key(other);
      if((dir<2?l<value:l>value)||(l==value&&i<u))rank++;
    }
    u=start+rank;
    if(gaps){
      for(int i=start;i<end;i++){
        if(readAt(i,v).a>0.){
          if(rank==0){u=i;break;}
          rank--;
        }
      }
    }
    vec4 dest=readAt(u,v);
    pixel=vec4(mix(dest.rgb,pixel.rgb,controls.x),dest.a);
  }
  gl_Position=vec4((vec2(coord(u,v))+.5)*2./vec2(size)-1.,0.,1.);
  gl_PointSize=1.;
}`;

export function createSort(gl:WebGL2RenderingContext){
  const prog=createProgram(gl,`#version 300 es
precision highp float;
in vec4 pixel;
out vec4 color;
void main(){color=pixel;}`,vertex);
  if(!prog)return null;
  const loc=(name:string)=>gl.getUniformLocation(prog,name);
  const params=loc('params'),region=loc('region'),controls=loc('controls');
  return (p:PostProcessSettings,w:number,h:number,r?:Rect)=>{
    const s=Math.max(1,Math.min(96,Math.round(p.creativeSize??24))),dir=p.creativeDirection??0;
    const {x,y,width,height}=r??{x:0,y:0,width:w,height:h};
    const [u,v,n,m,limit]=dir%2?[y,x,height,width,h]:[x,y,width,height,w];
    const start=u-u%s,span=Math.min(limit,Math.ceil((u+n)/s)*s)-start;
    gl.useProgram(prog);
    gl.uniform3i(params,s,dir,p.glitchSeed??1);
    gl.uniform3i(region,start,v,span);
    gl.uniform2f(controls,(p.creativeAmount??100)/100,(p.creativeDensity??70)/100);
    gl.drawArrays(gl.POINTS,0,span*m);
  };
}
