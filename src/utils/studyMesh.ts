import type { Limb, Study, Vec } from '../types/study';

const rad = Math.PI / 180;
const add = (a: Vec,b: Vec): Vec => [a[0]+b[0],a[1]+b[1],a[2]+b[2]];
const mul = (a: Vec,k: number): Vec => [a[0]*k,a[1]*k,a[2]*k];
const sub = (a: Vec,b: Vec) => add(a,mul(b,-1));
const dot = (a: Vec,b: Vec) => a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const cross = (a: Vec,b: Vec): Vec => [a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const unit = (a: Vec) => mul(a,1/(Math.hypot(...a)||1));
function turn([x,y,z]:Vec, yaw:number, pitch:number):Vec {
  const a=yaw*rad,b=pitch*rad, depth=z*Math.cos(a)-x*Math.sin(a);
  return [x*Math.cos(a)+z*Math.sin(a),y*Math.cos(b)-depth*Math.sin(b),y*Math.sin(b)+depth*Math.cos(b)];
}
export function dragVector(dx:number,dy:number,s:Study):Vec {
  return turn(turn([dx,dy,0],0,-s.pitch),-s.yaw,0);
}
type Ring = [number,number,number,number]; // height, width, depth, forward offset
type Face = { points:Vec[], tone:number };
type Anchor = { id:Limb|'head'|'torso', pos:Vec };
export function studyMesh(s:Study) {
  const faces:Face[]=[], handles:Anchor[]=[];
  function rings(rows:Ring[], origin:Vec, scale:number, tone:number, angle=0, segments=12) {
    const loops=rows.map(([y,w,d,z])=>Array.from({length:segments},(_,i)=>{
      const a=2*Math.PI*i/segments;
      return add(origin,mul(turn([Math.sin(a)*w,y,z+Math.cos(a)*d],angle,0),scale));
    }));
    for(let r=1;r<loops.length;r++) for(let i=0;i<segments;i++){
      const n=(i+1)%segments;
      faces.push({points:[loops[r-1][i],loops[r-1][n],loops[r][n],loops[r][i]],tone});
    }
  }
  function head(origin:Vec,k:number,angle:number) {
    const part=(rows:Ring[],x:number,y:number,z:number,tone:number,segments=10)=>
      rings(rows,add(origin,mul(turn([x,y,z],angle,0),k)),k,tone,angle,segments);
    part([[-.9,.02,.02,0],[-.82,.36,.36,0],[-.62,.53,.5,0],[-.31,.59,.54,0],[-.08,.55,.51,-.01],[.16,.49,.48,0],[.42,.39,.39,.035],[.63,.23,.29,.1],[.69,.1,.13,.16]],0,0,0,198);
    part([[-.22,.05,.03,0],[.07,.087,.11,.055],[.16,.15,.13,.075],[.21,.09,.06,0]],0,0,.48,203);
    for(const side of [-1,1]) {
      // Malar and mandibular planes share the cheek ridge and meet at the chin.
      const cheek = [[.11,.10,.49],[.38,.035,.39],[.48,.14,.28],[.31,.31,.38],[.14,.23,.46],[.23,.56,.32],[.10,.63,.34]];
      for (const indices of [[0,1,2,4],[4,2,3],[3,2,5],[4,3,5,6]]) {
        const ordered = side > 0 ? indices : [...indices].reverse();
        faces.push({points:ordered.map(i=>add(origin,mul(turn([side*cheek[i][0],cheek[i][1],cheek[i][2]],angle,0),k))),tone:197});
      }
      part([[-.14,.05,.03,0],[-.09,.19,.10,0],[-.035,.16,.06,0]],side*.25,-.075,.435,187,8);
      part([[-.045,.12,.045,0],[0,.15,.06,0],[.036,.11,.04,0]],side*.24,-.05,.448,151,8);
      part([[-.14,.04,.05,0],[-.08,.095,.10,0],[.12,.07,.07,0],[.16,.02,.03,0]],side*.535,-.025,-.015,185,8);
    }
    part([[-.045,.09,.04,0],[0,.17,.075,0],[.055,.115,.05,0]],0,.35,.417,178);
  }
  head([0,.08,0],1,0);
  const project=(p:Vec)=>turn(p,s.yaw,s.pitch);
  const light=unit([s.light[0],s.light[1],.6]);
  const polygons=faces.map(face=>{
    const pts=face.points.map(project);
    const n=unit(cross(sub(pts[1],pts[0]),sub(pts[2],pts[0])));
    const shade=Math.round(face.tone*(.42+s.intensity*(.23+.45*Math.max(0,dot(n,light)))));
    return { depth:pts.reduce((v,p)=>v+p[2],0)/pts.length, points:pts.map(p=>p[0].toFixed(4)+','+p[1].toFixed(4)).join(' '), color:'rgb('+[shade,Math.round(shade*.965),Math.round(shade*.92)].join(',')+')' };
  }).sort((a,b)=>a.depth-b.depth);
  return {polygons,handles:handles.map(h=>({...h,pos:project(h.pos)}))};
}

