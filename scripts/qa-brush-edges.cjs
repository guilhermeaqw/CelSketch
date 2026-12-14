const {app,BrowserWindow}=require('electron');
async function compare(){ await new Promise(resolve=>setTimeout(resolve,350));
  const stats=[];
  for(const zoom of [.55,1,2])for(const {id:preset} of qa.DEFAULT_BRUSHES){
    const errors=[];
    for(const smoothEdges of [false,true]){
      const canvas=document.createElement('canvas');
      canvas.width=420;canvas.height=130;
      const ctx=canvas.getContext('2d');
      ctx.scale(zoom,zoom);
      const points=[];
      for(let i=0;i<=380;i++){
        const p={x:(20+i)/zoom,y:(40+Math.round(i*.117))/zoom,pressure:.7};
        points.push(smoothEdges&&preset!=='sai_binary'?qa.refineSample(points,p,zoom):p);
      }
      qa.renderStroke(ctx,{tool:'brush',preset,points,size:9,opacity:1,color:'#111111',smoothing:0,smoothEdges});
      const data=ctx.getImageData(0,0,420,130).data;
      let err=0,total=0;
      for(let x=40;x<380;x++){
        let weight=0,sum=0;
        for(let y=0;y<130;y++){
          const a=data[(420*y+x)*4+3];
          weight+=a;sum+=a*(y+.5);
        }
        if(weight){err+=Math.abs(sum/weight-40-(x+.5-20)*.117);total++}
      }
      if(!total)throw Error('Empty '+preset);
      errors.push(+(err/total).toFixed(3));
    }
    stats.push({preset,zoom,before:errors[0],after:errors[1]});
  }
  return stats;
}
app.whenReady().then(async()=>{
  const code=require('esbuild').buildSync({stdin:{contents:"export {renderStroke} from './src/utils/canvasRenderer';export {DEFAULT_BRUSHES} from './src/utils/brushCatalog';export {refineSample} from './src/components/canvas/refineSample'",resolveDir:process.cwd()},bundle:true,write:false,format:'iife',globalName:'qa',define:{'import.meta.env.DEV':'false'}}).outputFiles[0].text;
  const w=new BrowserWindow({show:false});
  await w.loadFile(__filename);
  const rows=await w.webContents.executeJavaScript('try{'+code+'\n('+compare+')()}catch(e){String(e.stack)}');if(typeof rows==='string')throw Error(rows);
  console.table(rows);
  app.exit(rows.some(r=>r.preset==='sai_binary'?r.before!==r.after:['sai_pen','sai_inkpen'].includes(r.preset)&&r.after>=r.before)?1:0);
}).catch(e=>{console.error(e);app.exit(1)});
