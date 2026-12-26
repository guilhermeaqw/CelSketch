import {unpackProjectPayload} from './projectCodec.ts';
import {preloadOpeningFrame} from './imageCache.ts';

// Only prepare the exposed cel, including held drawings. The library's
// thumbnail decoder uses the codec directly and never warms the stage.
export async function openProject(payload:Parameters<typeof unpackProjectPayload>[0]){
  const data=await unpackProjectPayload(payload);
  const frame=Math.max(1,Math.min(1000,data.totalFrames||60,data.playStart??1));
  // Legacy projects may omit the frame map on an empty layer.
  const layers=(data.layers??[]).map(layer=>layer.frames ? layer : {...layer,frames:{}});
  await preloadOpeningFrame(layers,frame);
  return data;
}
