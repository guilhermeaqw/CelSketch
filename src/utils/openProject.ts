import {unpackProjectPayload} from './projectCodec';
import {getEffectiveFrameStrokes, isLayerEffectivelyVisible, preloadFrameImages} from './layerResolver';

// Only prepare the exposed cel, including held drawings. The library's
// thumbnail decoder uses the codec directly and never warms the stage.
export async function openProject(payload:Parameters<typeof unpackProjectPayload>[0]){
  const data=await unpackProjectPayload(payload);
  const frame=Math.max(1,Math.min(1000,data.totalFrames||60,data.playStart??1));
  const layers=data.layers??[];
  const first=layers.filter(l=>l.frames && (l.maskLayerId||l.type==='drawing') &&
    isLayerEffectivelyVisible(l,layers)).map(layer=>({
      ...layer,frames:{[frame]:getEffectiveFrameStrokes(layer,frame)}
    }));
  // Masks may be hidden in the stack but still affect the visible composite.
  const masks=new Set(first.map(l=>l.maskLayerId).filter(Boolean));
  for(const layer of layers){
    if(layer.frames&&masks.has(layer.id)&&!first.some(l=>l.id===layer.id))
      first.push({...layer,frames:{[frame]:getEffectiveFrameStrokes(layer,frame)}});
  }
  await preloadFrameImages(first,frame,frame);
  return data;
}
