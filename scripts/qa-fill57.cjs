// node scripts/qa-fill57.cjs — compare only floodFill.ts, sharing real renderer dependencies.
const fs=require('node:fs'), path=require('node:path'), cp=require('node:child_process');
const root=path.resolve(__dirname,'..'), modulePath='src/utils/floodFill.ts';
const base='1c25f2d';
async function launch(){
  const dir=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'fill57-'));
  try{
    const before=cp.execFileSync('git',['show',base+':'+modulePath],{cwd:root,encoding:'utf8'});
    const after=fs.readFileSync(path.join(root,modulePath),'utf8');
    const hash=s=>require('node:crypto').createHash('sha256').update(s.replace(/\r\n/g,'\n')).digest('hex').slice(0,12);
    console.log(base,hash(before),'current',hash(after));
    await require('esbuild').build({
      stdin:{contents:`import {performFloodFill as a} from 'baseline';
        import {performFloodFill as b} from 'candidate';
        window.run=()=> (${compare.toString()})(a,b);`,resolveDir:root},
      plugins:[{name:'snapshots',setup(build){
        build.onResolve({filter:/^(baseline|candidate)$/},args=>({path:args.path,namespace:'snapshot'}));
        build.onLoad({filter:/.*/,namespace:'snapshot'},args=>({
          contents:args.path==='baseline'?before:after,loader:'ts',resolveDir:path.dirname(path.join(root,modulePath))
        }));
      }}],bundle:true,outfile:path.join(dir,'qa.js'),jsx:'automatic',
      define:{'process.env.NODE_ENV':'"production"'}
    });
    fs.writeFileSync(path.join(dir,'index.html'),'<meta charset="utf-8"><script src="qa.js"></script>');
    const result=cp.spawnSync(require('electron'),[__filename,dir],{stdio:'inherit',windowsHide:true,timeout:100000});
    if(result.error)throw result.error;
    process.exitCode=result.status??1;
    if(hash(after)!==hash(fs.readFileSync(path.join(root,modulePath),'utf8')))throw Error('Source changed during run. Repeat QA.');
  }finally{fs.rmSync(dir,{recursive:true,force:true,maxRetries:5})}
}

function compare(a,b){
  const rect=(x,y,r,d)=>[{x,y},{x:r,y},{x:r,y:d},{x,y:d}];
  const rows=[];
  for(const [w,h] of [[1920,1080],[3840,2160]]){
    const x=w/2,y=h/2;
    const stroke=(points,i)=>({id:'wall'+i,tool:'fill',color:'#222222',size:1,opacity:1,artLayer:'LA',points});
    const box=[rect(x-304,y-204,x+304,y-200),rect(x-304,y+200,x+304,y+204),
      rect(x-304,y-200,x-300,y+200),rect(x+300,y-200,x+304,y+200)];
    const gap=[...box.slice(0,3),rect(x+300,y-200,x+304,y-1),rect(x+300,y+1,x+304,y+200)];
    const selection=rect(x-100,y-75,x+100,y+75);
    const counts={};
    for(const [name,shapes,expand,close,clip,invert=false] of [
      ['default',box,1,10],['opaque',[rect(0,0,w,h)],1,0],['box',box,0,0],['open',[],0,0],['selection',box,0,0,selection],
      ['inverse',box,1,0,rect(x+10,y-50,x+110,y+50),true],
      ['gap-open',gap,0,0],['gap-closed',gap,0,2],['expand',box,3,0],
      ['outside',box,0,0,selection,true]
    ]){
      const layers=[{id:'ink',type:'drawing',visible:true,opacity:1,frames:{1:shapes.map(stroke)}}];
      function run(fn){
        const t=performance.now();
        const out=fn(layers,'ink',name==='default'?'all':'active',1,w,h,x,y,'#3498ef',32,expand,close,clip,invert);
        const ms=performance.now()-t;
        if(!out)return {bounds:null,data:new Uint32Array(),ms};
        const {canvas,x:l,y:top,w:cw,h:ch}=out;
        const data=new Uint32Array(canvas.getContext('2d').getImageData(0,0,cw,ch).data.buffer);
        canvas.width=0;
        return {bounds:[l,top,cw,ch],data,ms};
      }
      const times=[[],[]];
      let pixels=0,diff=0;
      for(let pass=0;pass<3;pass++){
        const order=pass%2?[1,0]:[0,1];
        const pair=[];
        for(const i of order){pair[i]=run(i?b:a);times[i].push(pair[i].ms)}
        const [old,next]=pair;
        if(JSON.stringify(old.bounds)!==JSON.stringify(next.bounds))throw Error(name+' bounds '+old.bounds+' vs '+next.bounds);
        pixels=0;
        for(let i=0;i<old.data.length;i++){
          if(old.data[i])pixels++;
          if(old.data[i]!==next.data[i])diff++;
        }
        if((name==='outside')!==(old.bounds===null))throw Error(name+' unexpected null status');
      }
      counts[name]=pixels;
      const med=arr=>arr.sort((a,b)=>a-b)[1].toFixed(1);
      rows.push([w,name,pixels,diff,...times.map(med)]);
    }
    if(counts.open!==w*h || counts.selection!==30000 || counts.box!==240000 ||
       counts.expand<=counts.box || counts.inverse>=counts.box ||
       counts['gap-open']<=counts.box || counts['gap-closed']!==counts.box)
      throw Error('Invalid fixture '+JSON.stringify(counts));
  }
  let seed=57;
  const rand=n=>((seed=Math.imul(1664525,seed)+1013904223>>>0)>>>8)%n;
  for(let k=0;k<250;k++){
    const w=1+rand(64),h=1+rand(64);
    const marks=Array.from({length:rand(14)},(_,i)=>{
      const x=rand(w),y=rand(h);
      return {id:String(i),tool:'fill',artLayer:'LA',color:i%2?'#ffffff':'#413720',
        size:1,opacity:(rand(10)+1)/10,points:rect(x,y,x+1+rand(w),y+1+rand(h))};
    });
    const args=[[{id:'ink',type:'drawing',visible:true,opacity:1,frames:{1:marks}}],
      'ink',k%3?'active':'all',1,w,h,rand(w),rand(h),'#1177dd',rand(256),rand(5),
      k%2?rand(49):0,k%4?null:rect(0,0,1+rand(w),1+rand(h)),!!rand(2)];
    const read=fn=>{
      const out=fn(...args);
      if(!out)return null;
      const {canvas,x,y,w,h}=out;
      const bytes=canvas.getContext('2d').getImageData(0,0,w,h).data;
      canvas.width=0;
      return JSON.stringify([x,y,w,h,...new Uint32Array(bytes.buffer)]);
    };
    if(read(a)!==read(b))throw Error('Random case '+k+' failed');
  }
  return rows;
}

if(!process.versions.electron)launch().catch(e=>{console.error(e);process.exitCode=1});
else{
  const {app,BrowserWindow}=require('electron');
  const dir=process.argv[2];
  app.setPath('userData',dir);
  app.setPath('sessionData',dir);
  app.whenReady().then(async()=>{
    const win=new BrowserWindow({show:false,webPreferences:{offscreen:true,backgroundThrottling:false}});
    win.webContents.on('console-message',(_,level,msg)=>{if(level>=3)console.error(msg)});
    await win.loadFile(path.join(dir,'index.html'));
    const rows=await win.webContents.executeJavaScript('window.run()');
    console.log("250 randomized cases passed");
    console.log('width case painted diff baseline_ms current_ms (median 3)');
    for(const row of rows)console.log(...row);
    app.exit(rows.some(row=>row[3])?1:0);
  }).catch(e=>{console.error(e);app.exit(1)});
}
