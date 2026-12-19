import {getCachedImage} from '../utils/layerResolver';
import {droppedImageSources} from './droppedImageSources';

export function imageURL(blob:Blob){
  if(blob.size>64*1024*1024)throw new RangeError('Imagem maior que 64 MB.');
  return new Promise<string>((resolve,reject)=>{
    const reader=new FileReader();
    reader.onload=()=>resolve(String(reader.result));
    reader.onerror=()=>reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

export async function imageSize(url:string, project=false){
  const image=project ? new Image() : getCachedImage(url);
  if(project) image.src=url;
  await image.decode();
  const w=image.naturalWidth,h=image.naturalHeight;
  if(!w||!h||w*h>33554432)throw new RangeError('Dimensões de imagem incompatíveis.');
  return {w,h};
}

// Capture files and browser URLs synchronously before the drop event expires.
export async function* readImages(input:File[]|DataTransfer, project=false){
  const files=Array.from(Array.isArray(input)?input:input.files).filter(f=>f.type.startsWith('image/')||/\.(png|jpg|jpeg|webp|gif|avif|bmp)$/i.test(f.name));
  let remote:string|undefined;
  if(!files.length&&!Array.isArray(input)){
    for(const source of droppedImageSources(input)){
      remote=source.startsWith('data:')?source:await window.harmonyAPI?.refImportImage?.(source).catch(()=>null) || undefined;
      if(remote)break;
    }
  }
  if(!files.length&&!remote)throw Error('Imagem indisponível.');
  for(const file of files.length?files:[undefined]){
    const url=file?await imageURL(file):remote!;
    const name=file?.name.replace(/\.[^.]+$/,'')||'Imagem';
    const {w,h}=await imageSize(url,project);
    if(project && (w>10240 || h>10240))throw Error('O limite da tela é 10240 px por lado. Insira como camada.');
    yield {name,width:w,height:h,imageDataUrl:url};
  }
}

export function imageError(error:unknown){
  window.alert(error instanceof Error && !(error instanceof DOMException)
    ? error.message : 'Não foi possível abrir a imagem.');
}
