import type {PostProcessSettings} from '../types/postProcess';
import {createProgram} from './postProgram';

// Same cell coordinates, palette and luminance weights as creativePost.
// Texture coordinates start at the bottom. Pattern coordinates start at the top.
const source = `#version 300 es
precision highp float;
precision highp int;
uniform highp sampler2D image;
uniform ivec4 params;
uniform vec2 controls;
uniform vec3 ca,cb;
out vec4 color;
float sat(float f){return clamp(f,0.,1.);}
float noiseAt(int x,int y,int seed){
  uint a=uint(x)*0x9e3779b1u ^ uint(y)*0x85ebca6bu ^ uint(seed);
  a=(a^(a>>16u))*0x7feb352du;
  a=(a^(a>>15u))*0x846ca68bu;
  return float(a^(a>>16u))/4294967296.;
}
float lum(vec4 v){return dot(v.rgb,vec3(54.,183.,19.)/256.);}
int px(float f){return max(1,int(floor(f+.5)));}
ivec2 dims,pt;
vec4 readAt(ivec2 offset){
  ivec2 coord=clamp(pt+offset,ivec2(0),dims-1);
  return floor(texelFetch(image,ivec2(coord.x,dims.y-1-coord.y),0)*255.+.5);
}
vec3 effect(vec4 p){
  int style=params.x,s=params.y,dir=params.z,seed=params.w;
  float d=controls.y,L=lum(p),f=float(s);
  int x=pt.x,y=pt.y;
  bool vert=dir%2==1;
  int u=vert?y:x,v=vert?x:y,sg=dir<2?1:-1;
  int pitch=max(2,px(f/6.)),cell=px(f/3.);
  ivec2 axis=vert?ivec2(0,sg):ivec2(sg,0);
  if(style==1||style==8||style==10){
    int h=px(f/(style==1?8.:style==8?16.:5.));
    vec4 l=readAt(ivec2(-h,0)),r=readAt(ivec2(h,0)),a=readAt(ivec2(0,-h)),b=readAt(ivec2(0,h));
    if(style==10){
      vec3 c=p.rgb;
      float total=1.;
      for(int k=0;k<4;k++){
        vec4 q=k==0?l:k==1?r:k==2?a:b;
        float diff=lum(q)-L,w=q.a/255.*(1.+3.*d)/(1.+diff*diff/1800.);
        total+=w;c+=q.rgb*w;
      }
      return .94*c/total+(floor(L/28.+.5)*28.-L)*d*.55+(noiseAt(x,y,seed)-.5)*12.+14.;
    }
    float edge=abs(lum(l)-lum(r))+abs(lum(a)-lum(b))+abs(l.a-r.a)+abs(a.a-b.a);
    if(style==1){
      float glow=sat(edge*(.006+.012*d))*(.88+.12*noiseAt(0,0,seed)),k=L/255.;
      return p.rgb*.18+ca*(k*k*.55+glow*(1.-k))+cb*(k*.55+glow*k);
    }
    float tone=L<54.?0.:L<168.&&(u+sg*v)%pitch==0?40.:L<128.?188.:255.;
    return vec3(tone*(1.-sat((edge-16.)*(.012+.025*d))));
  }
  if(style==2||style==6){
    int band=v/(style==2?cell:pitch),id=style==2?u/s:0;
    if(noiseAt(id,band,seed)>=d)return p.rgb;
    vec4 j=readAt(-axis*px(f*(.15+.85*noiseAt(id,band,seed+31))));
    if(j.a==0.)return p.rgb;
    if(style==2)return vec3(floor(j.r/24.+.5)*24.,j.g,floor(j.b/32.+.5)*32.)+(L-lum(j))*.22;
    float z=noiseAt(u,v,seed);
    return mix(vec3(j.r,p.g,j.b),z<.5?ca:cb,.18+z*.34);
  }
  if(style==3){
    int m=(u/px(f/18.))%3;
    vec3 mask=vec3(1.-.32*d);mask[m]=1.;
    return mask*p.rgb*((v+seed)%pitch==0?1.-.48*d:1.08);
  }
  if(style==5){
    float wave=mod(float((v+seed+u/6)*sg),f)/f;
    return mix(ca,cb,abs(2.*wave-1.))*(.22+L/190.)*(v%pitch==0?1.-.7*d:1.);
  }
  if(style==7){
    int gap=px(f*(.75+.25*noiseAt(0,0,seed)));
    vec4 j=readAt(-axis*gap),k=readAt(-axis*px(float(gap)/2.));
    float w=j.a/255.*.34*d,z=k.a/255.*.46;
    return p.rgb*(1.-w-z)+w*(j.rgb+ca)*.5+z*(k.rgb+cb)*.5;
  }
  if(style==9){
    vec2 q=(vec2((u+(v/cell)%2*(cell/2))%cell,v%cell)+.5)/float(cell)-.5;
    float ink=sat(.5+float(cell)*((1.-L/255.)*(.24+.22*d)-dot(q,q)));
    return 255.*(1.-ink)+p.rgb*.32*ink;
  }
  if(style==11){
    float k=L/255.,tone=16.+226.*k*k*(3.-2.*k)+(noiseAt(x,y,seed)-.5)*d*9.;
    float warm=(k-.46)*d*76.;
    return tone+.86*(p.rgb-L)+vec3(warm,4.,-warm);
  }
  vec4 j=readAt(-axis*px(f/10.)),k=readAt(axis*px(f/10.));
  float grain=(noiseAt(x,y,seed)-.5)*d*48.+8.;
  return vec3(.55*p.r+.42*(j.a>0.?j.r:p.r)+9.,.91*p.g,.5*p.b+.36*(k.a>0.?k.b:p.b)+5.)+grain;
}
void main(){
  dims=textureSize(image,0);
  pt=ivec2(gl_FragCoord.xy);pt.y=dims.y-1-pt.y;
  vec4 p=readAt(ivec2(0));
  color=vec4(mix(p.rgb,effect(p),controls.x),p.a)/255.;
}
`;

export function canShade(p:PostProcessSettings){
  const n=p.creativeStyle??0;
  return n>0 && n<=12 && !p.bloomIntensity && !p.vignette && !p.filmGrain && !p.focusBlur && !p.motionBlur;
}
export function createCreative(gl:WebGL2RenderingContext){
  const program=createProgram(gl,source);
  if(!program)return null;
  const loc=(name:string)=>gl.getUniformLocation(program,name);
  const params=loc('params'),controls=loc('controls'),a=loc('ca'),b=loc('cb');
  const rgb=(l:WebGLUniformLocation|null,c:number)=>gl.uniform3f(l,c>>>16&255,c>>>8&255,c&255);
  return (p:PostProcessSettings)=>{
    gl.useProgram(program);
    gl.uniform4i(params,p.creativeStyle!,Math.max(1,Math.min(96,Math.round(p.creativeSize??24))),p.creativeDirection??0,p.glitchSeed??1);
    gl.uniform2f(controls,(p.creativeAmount??100)/100,(p.creativeDensity??70)/100);
    rgb(a,p.creativeColorA??0xff2050);
    rgb(b,p.creativeColorB??0x00eaff);
  };
}
