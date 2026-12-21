const {app,BrowserWindow}=require('electron');
const path=require('node:path'),fs=require('node:fs'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../dist');
const init=require('sql.js/dist/sql-wasm-inline.js');
app.whenReady().then(async()=>{
  const win=new BrowserWindow({show:false,webPreferences:{partition:'qa-clip45',sandbox:true}});
  await win.loadFile(path.join(root,'index.html'));
  const bytes=await win.webContents.executeJavaScript(`(()=>{
    const c=document.createElement('canvas');
    c.width=260;c.height=170;
    const ctx=c.getContext('2d');
    for(let x=0;x<c.width;x++){
      ctx.fillStyle='rgb('+x+',140,90)';
      ctx.fillRect(x,0,1,c.height)
    }
    return c.toDataURL().split(',')[1];
  })()`);
  const sql=await init(),db=new sql.Database();
  db.run('PRAGMA page_size=512;CREATE TABLE CanvasPreview(ImageData BLOB)');
  db.run('INSERT INTO CanvasPreview VALUES (?)',[Buffer.from(bytes,'base64')]);
  const clip=Buffer.concat([Buffer.from('CSFCHUNK'),Buffer.from(db.export())]);
  db.close();
  assert.equal(clip.indexOf(Buffer.from(bytes,'base64')),-1);
  const file=fs.readdirSync(path.join(root,'assets')).find(f=>/^importClipPreviews-.*js$/.test(f));
  const size=await win.webContents.executeJavaScript(`(async()=>{
    const {clipPreviews}=await import('./assets/${file}');
    for await(const item of clipPreviews(Uint8Array.from(atob('${clip.toString('base64')}'),c=>c.charCodeAt(0)))){
      const image=await createImageBitmap(new Blob([item.bytes],{type:item.mime}));
      return [image.width,image.height];
    }
  })()`);
  assert.deepEqual(size,[260,170]);
  console.log('PASS preview CLIP SQLite in packaged renderer',size);
  app.exit(0);
}).catch(err=>{console.error(err);app.exit(1)});
