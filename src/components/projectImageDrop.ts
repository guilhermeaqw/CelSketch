import type { DragEvent } from 'react';
import type { ImageProject, NewSceneSettings } from '../../electron/libraryAction';
import { useHarmonyStore as store } from '../store/useHarmonyStore';
import { recordingDefault } from '../store/recordings';
import { useStudio } from '../store/illustration';
import { useLayoutStore } from '../store/panelLayout';
import { imageError, readImages } from './imageInput';

type Launch = (settings:NewSceneSettings)=>void;

export function createImageProjects(action:NewSceneSettings) {
  if (!action.imageDataUrl) return;
  if (useStudio.getState().workspace !== 'illustration') useLayoutStore.getState().select('illustration');
  const first = {...action,imageDataUrl:action.imageDataUrl};
  for (const image of [first,...(action.otherImages ?? [])]) {
    const {name,width,height,imageDataUrl} = image;
    store.getState().createNewScene(name,width,height,action.fps,1);
    const scene=store.getState();
    // Very small images keep their native size within the minimum canvas.
    const x=Math.floor((scene.canvasWidth-width)/2);
    const y=Math.floor((scene.canvasHeight-height)/2);
    scene.importImageLayer(name,imageDataUrl,x,y,width,height);
    if(recordingDefault()) store.setState({timelapseRecording:true});
  }
}

export async function openImages(input:File[]|DataTransfer, launch:Launch=createImageProjects) {
  const images:ImageProject[]=[];
  let total=0;
  for await (const image of readImages(input,true)) {
    total+=image.imageDataUrl.length;
    if(total>Math.ceil(64*1024*1024/3)*4+1024) throw Error('Solte até 64 MB de imagens por vez.');
    images.push(image);
  }
  const [first,...otherImages]=images;
  launch({...first,otherImages,fps:store.getState().fps,frames:1,workspace:'illustration'});
}

export function projectDrop(launch?:Launch, close?:()=>void, busy=false) {
  return {
    onDragOver(event:DragEvent) {
      event.preventDefault();
      event.stopPropagation();
      event.dataTransfer.dropEffect=busy?'none':'copy';
    },
    onDrop(event:DragEvent) {
      event.preventDefault();
      event.stopPropagation();
      if (busy) return;
      void openImages(event.dataTransfer,launch).then(()=>close?.()).catch(imageError);
    }
  };
}
