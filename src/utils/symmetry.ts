import type { Point, Stroke, SymmetrySettings } from '../types/harmony';

export function readSymmetry(value?: Partial<SymmetrySettings>): SymmetrySettings {
  const mode = value?.mode;
  return {
    mode: mode==='horizontal' || mode==='cross' || mode==='radial' ? mode : 'vertical',
    x: typeof value?.x==='number' && Number.isFinite(value.x) ? value.x : null,
    y: typeof value?.y==='number' && Number.isFinite(value.y) ? value.y : null,
    sectors: Number.isFinite(value?.sectors) ? Math.max(2,Math.min(16,Math.round(value!.sectors!))) : 6
  };
}

export function symmetryCenter(settings: SymmetrySettings, width:number, height:number) {
  return {x:settings.x ?? width/2, y:settings.y ?? height/2};
}

export function pointRotation(x: number, y: number, angle: number) {
  const c = Math.cos(angle), s = Math.sin(angle);
  return (p: Point): Point => ({
    ...p,
    x: x + c * (p.x - x) - s * (p.y - y),
    y: y + s * (p.x - x) + c * (p.y - y)
  });
}

// The active selection stays in artwork space. Only the gesture is repeated.
export function symmetryCopies(stroke: Stroke, settings: SymmetrySettings, width:number, height:number): Stroke[] {
  if (!stroke.points.length || stroke.tool==='gradient') return [];
  const {x} = symmetryCenter(settings,width,height);
  const copies: Stroke[] = [];
  const boxShape = !stroke.ellipseQuad && ['rectangle','ellipse','polygon','star'].includes(stroke.tool);
  function copy(transform:(point:Point)=>Point, mirrorX=false, angle=0) {
    let points: Point[];
    if (angle && boxShape) {
      // Keep local dimensions intact. The renderer rotates the generated vertices.
      const a=stroke.points[0], b=stroke.points[stroke.points.length-1];
      const center={x:(a.x+b.x)/2,y:(a.y+b.y)/2};
      const moved=transform(center);
      points=stroke.points.map(p=>({...p,x:p.x+moved.x-center.x,y:p.y+moved.y-center.y}));
    } else points = stroke.points.map(transform);
    copies.push({
      ...stroke, id:stroke.id+'-sym'+(copies.length+1), points,
      ...(angle && boxShape ? {shapeRotationRad:(stroke.shapeRotationRad ?? 0)+angle} : {}),
      extraPolys:stroke.extraPolys?.map(poly=>poly.map(transform)),
      mirroredStampWidth:mirrorX && stroke.pressureMapping?.stamp ? 2*x : undefined
    });
  }
  visitSymmetry(settings,width,height,copy);
  return copies;
}

// Live painters can transform only new samples with the same arithmetic
// and sector order as the committed stroke.
export function visitSymmetry(settings: SymmetrySettings, width: number, height: number,
  visit: (transform: (point: Point) => Point, mirrorX?: boolean, angle?: number) => void) {
  const {x,y} = symmetryCenter(settings,width,height);
  if (settings.mode==='radial') {
    for (let i=1;i<settings.sectors;i++) {
      const angle=2*Math.PI*i/settings.sectors;
      visit(pointRotation(x,y,angle),false,angle);
    }
  } else {
    if (settings.mode!=='horizontal') visit(p=>({...p,x:2*x-p.x}),true);
    if (settings.mode!=='vertical') visit(p=>({...p,y:2*y-p.y}));
    if (settings.mode==='cross') visit(p=>({...p,x:2*x-p.x,y:2*y-p.y}),true);
  }
}
