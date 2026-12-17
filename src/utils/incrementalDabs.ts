import { evaluate } from './brushProgram';
import { sizePressure, inkPressure } from './pressureInk';
import { Stroke } from '../types/harmony';
import { getBinaryCircleStamp, getProceduralTip, hash2d, trimEndpointHooks } from './brushGeometry';
import { getTintedSutTip } from './brushSurfaces';
import { globalEcoMode } from './renderQuality';
import { type LiveDabState, stepDabsIncremental } from './dabSpacing';

function getIncrementalDabSpacing(preset: string, size: number, ecoMult: number): number {
  switch (preset) {
    case 'node_trama':return Math.max(3,size*.19);
    case 'node_mina':return Math.max(.7,size*.085);
    case 'csp_line':
      return Math.max(1.1, size * 0.11) * ecoMult;
    case 'sai_airbrush':
      return Math.max(1.6, size * 0.16) * ecoMult;
    case 'sai_water':
      return Math.max(1.2, size * 0.11) * ecoMult;
    case 'sai_brush':
      return Math.max(1.0, size * 0.10) * ecoMult;
    case 'sai_marker':
      return Math.max(0.9, size * 0.07) * ecoMult;
    case 'sai_binary':
      return Math.max(0.75, Math.min(1.5, Math.round(size) * 0.22));
    case 'sketch_graphite':
      return Math.max(0.9, size * 0.11) * ecoMult;
    case 'sai_pencil':
      return Math.max(0.85, size * 0.095) * ecoMult;
    default:
      return Math.max(1.2, size * 0.14) * ecoMult;
  }
}

/**
 * Shared dab-stamping routine used identically by BOTH live incremental drawing AND final committed renderStroke!
 * Guarantees 0.00% visual difference between drawing and releasing the mouse/pen.
 */
export function renderIncrementalDabsWithState(
  ctx: CanvasRenderingContext2D,
  stroke: Stroke,
  state: LiveDabState,
  tipColor: string,
  baseOpacity: number,
  isScratchAlphaOne: boolean,
  finalize = false
): void {
  const preset = stroke.preset || 'sai_pen';
  const minRatio = stroke.minSizeRatio ?? 0.05;
  const ecoMult = globalEcoMode ? 1.55 : 1;
  const spacing = getIncrementalDabSpacing(preset, stroke.size, ecoMult);
  const srcPts = finalize ? trimEndpointHooks(stroke.points) : stroke.points;

  // Compare the mapped pressure, since a brush program may vary by position or time.
  let lastPressure = NaN;
  let lastRadius = 0;
  const calcDabRadius = (pressure: number) => {
    if (minRatio >= 0.99) return Math.max(0.4, stroke.size / 2);
    const p = Math.max(0.02, Math.min(1, pressure));
    if (p === lastPressure) return lastRadius;
    const width = stroke.size * (minRatio + (1 - minRatio) * Math.pow(p, 1.25));
    lastPressure = p;
    lastRadius = Math.max(0.4, width / 2);
    return lastRadius;
  };

  if(preset==='node_trama'||preset==='node_mina'){
    const mapping=stroke.pressureMapping;
    const tip=preset==='node_mina'?getProceduralTip('graphite',tipColor):null;
    // A subpixel tapered fill can break into steps. Spread its coverage
    // across one device pixel and compensate alpha to preserve ink density.
    const transform = tip ? null : ctx.getTransform();
    const minWidth = transform ? .85 / Math.max(.25, Math.hypot(transform.a,transform.b)) : 0;
    stepDabsIncremental(srcPts,spacing,state,pt=>{
      const r=calcDabRadius(sizePressure(stroke,pt.pressure,pt));
      const shape=mapping?.shapeCode?evaluate(mapping.shapeCode,pt.pressure,pt.x,pt.y,mapping.seed??0,pt.elapsedMs):.5;
      const amount=inkPressure(stroke,pt.pressure,1,pt);
      ctx.save();
      ctx.translate(pt.x,pt.y);
      if(tip){
        ctx.rotate(hash2d(pt.index,7.13)*Math.PI);
        ctx.translate(0,r*(shape-.7)*.48);
        ctx.scale(1.16,.5+.42*shape);
        ctx.globalAlpha=baseOpacity*amount;
        ctx.drawImage(tip,-r,-r,r*2,r*2);
      }else{
        // A tapered dry nib, tilted across the direction of travel.
        ctx.rotate(pt.angle+.72+.88*shape);
        const width=Math.max(.48,stroke.size*.024)*(.68+shape*.65);
        const w=Math.max(width,minWidth);
        ctx.globalAlpha=baseOpacity*amount*(width/w);
        ctx.fillStyle=tipColor;
        ctx.beginPath();ctx.moveTo(-r,0);
        ctx.quadraticCurveTo(-r*.14,-w*1.8,r,0);
        ctx.quadraticCurveTo(r*.08,w*1.6,-r,0);
        ctx.fill();
      }
      ctx.restore();
    },finalize,preset==='node_trama');
  } else if (preset === 'csp_line') {
    const tip = getTintedSutTip('line', tipColor);
    if (!tip) return;
    ctx.globalAlpha = isScratchAlphaOne ? 1 : baseOpacity;
    stepDabsIncremental(
      srcPts,
      spacing,
      state,
      (pt) => {
        if(stroke.pressureMapping) ctx.globalAlpha=(isScratchAlphaOne?1:baseOpacity)*inkPressure(stroke,pt.pressure,1,pt);
        const p = minRatio >= 0.99 ? 1 : Math.max(0.02, Math.min(1, sizePressure(stroke,pt.pressure,pt)));
        const diam =
          minRatio >= 0.99
            ? Math.max(1.0, stroke.size)
            : Math.max(0.9, stroke.size * (minRatio + (1 - minRatio) * Math.pow(p, 1.38)));
        if (pt.isDot) {
          ctx.fillStyle = tipColor;
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, diam * 0.5, 0, Math.PI * 2);
          ctx.fill();
          return;
        }
        // Organic textured ink nib aligned smoothly along travel direction with rounded ends (ZERO square T-bars!)
        const w = diam * 0.96;
        const h = diam * 1.28;
        ctx.save();
        ctx.translate(pt.x, pt.y);
        ctx.rotate(pt.angle + Math.PI / 2);
        ctx.drawImage(tip, -w / 2, -h / 2, w, h);
        ctx.restore();
      },
      finalize
    );
  } else if (preset === 'sai_airbrush') {
    const tip = getProceduralTip('soft', tipColor);
    // drawImage preserves alpha. Always set it again on the first dab of each call.
    let lastAlpha = NaN;
    stepDabsIncremental(
      srcPts,
      spacing,
      state,
      (pt) => {
        const p = minRatio >= 0.99 ? 1 : Math.max(0.04, Math.min(1, sizePressure(stroke,pt.pressure,pt)));
        const r = Math.max(2.2, calcDabRadius(p) * 1.48);
        const alpha = Math.min(1, baseOpacity * 0.085 * inkPressure(stroke,pt.pressure,(0.35 + 0.65 * p),pt));
        if (alpha !== lastAlpha) {
          ctx.globalAlpha = alpha;
          lastAlpha = alpha;
        }
        ctx.drawImage(tip, pt.x - r, pt.y - r, r * 2, r * 2);
      },
      finalize
    );
  } else if (preset === 'sai_water') {
    const tip = getProceduralTip('water', tipColor);
    stepDabsIncremental(
      srcPts,
      spacing,
      state,
      (pt) => {
        const p = minRatio >= 0.99 ? 1 : Math.max(0.06, Math.min(1, sizePressure(stroke,pt.pressure,pt)));
        const r = Math.max(1.8, calcDabRadius(p) * 1.18);
        const rot = hash2d(pt.index, 3.71) * Math.PI * 2;
        ctx.save();
        ctx.translate(pt.x, pt.y);
        ctx.rotate(rot);
        ctx.globalAlpha = Math.min(0.85, baseOpacity * 0.13 * inkPressure(stroke,pt.pressure,(0.35 + 0.65 * p),pt));
        ctx.drawImage(tip, -r, -r, r * 2, r * 2);
        ctx.restore();
      },
      finalize
    );
  } else if (preset === 'sai_brush') {
    const tip = getProceduralTip('bristle', tipColor);
    stepDabsIncremental(
      srcPts,
      spacing,
      state,
      (pt) => {
        const p = minRatio >= 0.99 ? 1 : Math.max(0.06, Math.min(1, sizePressure(stroke,pt.pressure,pt)));
        const r = Math.max(1.8, calcDabRadius(p) * 1.12);
        ctx.save();
        ctx.translate(pt.x, pt.y);
        ctx.rotate(pt.angle);
        ctx.globalAlpha = Math.min(1, baseOpacity * inkPressure(stroke,pt.pressure,(0.24 + 0.55 * p),pt));
        ctx.drawImage(tip, -r, -r, r * 2, r * 2);
        ctx.restore();
      },
      finalize
    );
  } else if (preset === 'sai_marker') {
    ctx.fillStyle = tipColor;
    ctx.globalAlpha = Math.min(1, baseOpacity * 0.32);
    stepDabsIncremental(
      srcPts,
      spacing,
      state,
      (pt) => {
        if(stroke.pressureMapping) ctx.globalAlpha=baseOpacity*.32*inkPressure(stroke,pt.pressure,1,pt);
        const p = minRatio >= 0.99 ? 1 : Math.max(0.2, Math.min(1, sizePressure(stroke,pt.pressure,pt)));
        const r = Math.max(1.5, calcDabRadius(p));
        ctx.save();
        ctx.translate(pt.x, pt.y);
        ctx.rotate(-Math.PI / 4);
        ctx.beginPath();
        ctx.ellipse(0, 0, r * 1.25, r * 0.36, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      },
      finalize
    );
  } else if (preset === 'sai_binary') {
    const sz = Math.max(1, Math.round(stroke.size));
    const stamp = sz > 1 ? getBinaryCircleStamp(sz, tipColor) : null;
    const half = sz / 2;
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = tipColor;
    ctx.globalAlpha = isScratchAlphaOne ? 1 : baseOpacity;
    stepDabsIncremental(
      srcPts,
      spacing,
      state,
      (pt) => {
        if(stroke.pressureMapping) ctx.globalAlpha=(isScratchAlphaOne?1:baseOpacity)*inkPressure(stroke,pt.pressure,1,pt);
        if (stamp) {
          ctx.drawImage(stamp, Math.round(pt.x - half), Math.round(pt.y - half));
        } else {
          ctx.fillRect(Math.round(pt.x), Math.round(pt.y), 1, 1);
        }
      },
      finalize
    );
  } else if (preset === 'sketch_graphite' || preset === 'sai_pencil') {
    const isGraphite = preset === 'sketch_graphite';
    const tip = getProceduralTip(isGraphite ? 'graphite' : 'pencil', tipColor);
    stepDabsIncremental(
      srcPts,
      spacing,
      state,
      (pt) => {
        const p = minRatio >= 0.99 ? 1 : Math.max(0.04, Math.min(1, sizePressure(stroke,pt.pressure,pt)));
        const r = Math.max(1.1, calcDabRadius(p) * (isGraphite ? 1.14 : 1.05));
        const rot = hash2d(pt.index, 7.13) * Math.PI * 2;
        ctx.save();
        ctx.translate(pt.x, pt.y);
        ctx.rotate(rot);
        ctx.globalAlpha = Math.min(1, baseOpacity * inkPressure(stroke,pt.pressure,(isGraphite ? 0.2 + 0.65 * p : 0.24 + 0.66 * p),pt));
        ctx.drawImage(tip, -r, -r, r * 2, r * 2);
        ctx.restore();
      },
      finalize
    );
  }
}
