const {app,BrowserWindow}=require('electron');
const assert=require('node:assert/strict');
const {build}=require('esbuild');
if(process.env.CELSKETCH_TEST_PROFILE)app.setPath('userData',process.env.CELSKETCH_TEST_PROFILE);
app.whenReady().then(async()=>{
  const win=new BrowserWindow({show:false});
  await win.loadURL('data:text/html,<body></body>');
  const bundle=await build({entryPoints:['src/components/stage/paintClipboardSelection.ts'],
    bundle:true,write:false,globalName:'clipboardPaint'});
  const pixels=await win.webContents.executeJavaScript(bundle.outputFiles[0].text+`
    (()=>{
      function sample(bg,ink,inverted=false){
        const canvas=document.createElement('canvas');
        canvas.width=canvas.height=8;
        const ctx=canvas.getContext('2d');
        const square=[{x:3,y:3},{x:9,y:3},{x:9,y:9},{x:3,y:9}];
        clipboardPaint.paintClipboardSelection(ctx,[square],inverted,12,12,2,2,bg,()=>{
          if(!ink)return;
          ctx.translate(2,2);
          ctx.fillStyle='red';
          ctx.fillRect(0,0,4,4);
          ctx.globalCompositeOperation='destination-out';
          ctx.fillRect(2,2,1,1);
        });
        return [0,1,2,4].map(i=>Array.from(ctx.getImageData(i,i,1,1).data));
      }
      return [sample(true,true),sample(true,false),sample(false,true),sample(true,false,true)];
    })()`);
  const t=[0,0,0,0],w=[255,255,255,255],r=[255,0,0,255];
  assert.deepEqual(pixels,[[t,w,r,w],[t,w,w,w],[t,t,r,t],[w,t,t,t]]);
  console.log('Clipboard paper and transparent selections OK');
  app.exit();
}).catch(error=>{console.error(error);app.exit(1)});
