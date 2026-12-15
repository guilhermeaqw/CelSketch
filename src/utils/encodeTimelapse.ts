import { BufferTarget, CanvasSource, Mp4OutputFormat, Output } from 'mediabunny';

import type {ReelSource} from '../store/recordings';
export interface VideoSettings { seconds:number; mark:string; x:number; y:number }
type Capture = Blob | string;
export function drawCapture(ctx:CanvasRenderingContext2D,img:HTMLImageElement,settings:VideoSettings){
  const {width,height}=ctx.canvas;
  const fit=Math.min(width/img.naturalWidth,height/img.naturalHeight);
  const w=Math.round(img.naturalWidth*fit),h=Math.round(img.naturalHeight*fit);
  ctx.fillStyle='#fff';
  ctx.fillRect(0,0,width,height);
  ctx.drawImage(img,Math.floor((width-w)/2),Math.floor((height-h)/2),w,h);
  if(!settings.mark.trim())return;
  ctx.save();
  const size=Math.min(width,height)*.055;
  ctx.font='600 '+size+'px "Segoe UI",sans-serif';
  ctx.textAlign='center';ctx.textBaseline='middle';
  const pad=Math.min(width*.46,ctx.measureText(settings.mark).width/2)+width*.02;
  ctx.fillStyle='rgba(255,255,255,.88)';
  ctx.shadowColor='#000';ctx.shadowBlur=size*.2;
  ctx.fillText(settings.mark,pad+settings.x*(width-2*pad),size+settings.y*(height-2*size),width*.92);
  ctx.restore();
}

export async function decode(frame: Capture, index: number) {
  const image = new Image();
  const url = typeof frame === 'string' ? frame : URL.createObjectURL(frame);
  try {
    image.src = url;
    await image.decode();
    return image;
  } catch {
    const name = frame instanceof File ? frame.name : 'quadro ' + (index + 1);
    throw new Error('Não foi possível ler ' + name + '. Confira a sequência de imagens.');
  } finally {
    if (typeof frame !== 'string') URL.revokeObjectURL(url);
  }
}

// Use a media clock, independent of repaint rate, window focus and decoding time.
export async function encodeTimelapse(frames: ReelSource, settings: VideoSettings, progress: (percent: number) => void) {
  if (!frames.length) throw new Error('Nenhum quadro disponível.');
  const first = await decode(await frames.get(0), 0);
  const canvas = document.createElement('canvas');
  const scale = Math.min(1, 1920 / Math.max(first.naturalWidth, first.naturalHeight));
  const even = (n: number) => Math.max(2, Math.ceil(n * scale / 2) * 2);
  canvas.width = even(first.naturalWidth);
  canvas.height = even(first.naturalHeight);
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) throw new Error('Não foi possível preparar o vídeo.');

  const target = new BufferTarget();
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target });
  let encoded = 0;
  const video = new CanvasSource(canvas, {
    codec: 'avc', bitrate: 6_000_000, latencyMode: 'quality',
    onEncodedPacket: () => { encoded++; }
  });
  const duration=Math.max(0.1,settings.seconds);
  const count=Math.min(frames.length,Math.max(2,Math.round(duration*60)));
  output.addVideoTrack(video);
  try {
    await output.start();
    let last = -1;
    for(let i=0;i<count;i++){
      const index=count===1?0:Math.round(i*(frames.length-1)/(count-1));
      const img=index===0?first:await decode(await frames.get(index),index);
      drawCapture(ctx,img,settings);
      await video.add(i*duration/count,duration/count);
      const pct=Math.floor((i+1)*99/count);
      if (pct !== last) progress(last = pct);
    }
    await output.finalize();
  } catch (error) {
    await output.cancel().catch(() => {});
    throw error;
  }
  if (!target.buffer?.byteLength || encoded !== count) {
    throw new Error('O vídeo ficou incompleto. Nenhum arquivo foi salvo.');
  }
  progress(100);
  return new Uint8Array(target.buffer);
}
