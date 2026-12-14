const {app,BrowserWindow}=require('electron');
const fs=require('fs');
async function check(inputs){
 const sequence=[];
 for(const name of ['10','2']){
  const c=document.createElement('canvas'); c.width=c.height=32;
  const ctx=c.getContext('2d');ctx.fillStyle=name==='2'?'red':'blue';ctx.fillRect(0,0,32,32);
  sequence.push(new File([await new Promise(r=>c.toBlob(r))],name+'.png',{type:'image/png'}))
 }
 const results=[];
 for(const files of [sequence,...inputs.map(([name,type,data])=>[new File([Uint8Array.from(atob(data),c=>c.charCodeAt(0))],name,{type})])]){
  const stamp={...await qa.importStamp(files),speed:1,spacing:80};
  if(new Set(stamp.frames).size<2)throw Error('Missing animation');
  const s={pressureMapping:{stamp}};
  const bytes=await qa.packProjectToZip({layers:[{frames:{1:[s,s]}}]});
  const project=await qa.unpackProjectPayload({bytes});
  for(const stroke of project.layers[0].frames[1])if(JSON.stringify(stroke.pressureMapping.stamp)!==JSON.stringify(stamp))throw Error('Roundtrip mismatch');
  results.push([files[0].name,stamp.frames.length,bytes.length]);
 }
 return results
}
app.whenReady().then(async()=>{
 const inputs=process.argv.slice(2).map(p=>[p,p.endsWith('.gif')?'image/gif':'video/mp4',fs.readFileSync(p,'base64')]);
 const code=require('esbuild').buildSync({stdin:{contents:"export {packProjectToZip,unpackProjectPayload} from './src/utils/projectCodec';export {importStamp} from './src/utils/importStamp'",resolveDir:process.cwd()},bundle:true,write:false,platform:'browser',format:'iife',globalName:'qa'}).outputFiles[0].text;
 const w=new BrowserWindow({show:false});await w.loadFile(__filename);
 console.log(await w.webContents.executeJavaScript(code+'\n('+check+')('+JSON.stringify(inputs)+')'));
 app.exit(0)
}).catch(e=>{console.error(e);app.exit(1)})
