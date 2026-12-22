const {buildSync}=require('esbuild');

function check({paintSmudgeAppend,invalidateSmudgeAppend,smudgeRegion,strokeCurve,liveBrushPreview,setGlobalEcoMode}) {
  const width=720,height=132;
  const surface=()=>Object.assign(document.createElement('canvas'),{width,height})
    .getContext('2d',{willReadFrequently:true});
  const base=surface(),actual=surface(),expected=surface();
  const data=base.createImageData(width,height);
  for(let i=0;i<data.data.length;i++) data.data[i]=(i*37+(i>>7)*11)%256;
  base.putImageData(data,0,0);
  const read=ctx=>ctx.getImageData(0,0,width,height).data;
  let resets=0,frames=0;
  const background=()=>{resets++;return base.canvas};
  for(const preset of ['blur_smudge','blur_drag','smudge:pigment']) {
    for(const locked of [false,true]) {
      const stroke={id:'test',tool:'brush',preset,opacity:.83,size:24,minSizeRatio:.18,
        smoothing:locked?35:0,alphaLock:locked,points:[]};
      setGlobalEcoMode(locked);
      let revision='a';
      const compare=(final=false)=>{
        if(!paintSmudgeAppend(actual,stroke,background,revision,final)) throw Error('Unexpected fallback');
        expected.clearRect(0,0,width,height);
        expected.drawImage(base.canvas,0,0);
        const curve=final ? strokeCurve(stroke.points,stroke.smoothing) : liveBrushPreview(stroke,stroke.smoothing).points;
        smudgeRegion(expected,curve,stroke,stroke.opacity,locked?1.55:1);
        const a=read(actual),b=read(expected);
        for(let j=0;j<a.length;j++) if(a[j]!==b[j])
          throw Error([preset,locked,frames,j,a[j],b[j]].join(' '));
        frames++;
      };
      const before=resets;
      for(let i=0;i<68;i++){
        stroke.points.push({x:340-370*Math.cos(i*.11),y:65+60*Math.sin(i*.22),
          pressure:.12+.88*Math.min(i/48,1),elapsedMs:i*5});
        if(i)compare();
      }
      const original=read(base);
      if(!read(actual).some((v,i)=>v!==original[i])) throw Error('Missing smudge');
      if(resets-before>32) throw Error('Too many full replays '+(resets-before));
      compare(true);
      const afterFinal=resets;
      compare();
      if(resets!==afterFinal+1) throw Error('Final retained checkpoint');
      stroke.points.at(-1).x-=75;
      compare();
      stroke.points[8].pressure=.99;
      compare();
      stroke.points.length=32;
      compare();
      stroke.points=[{x:20,y:10},{x:20,y:10}];
      compare();
      stroke.points=[{x:30,y:60},{x:600,y:90},{x:70,y:65}];
      compare();
      revision='b';
      base.fillStyle='#7138ab';
      base.fillRect(0,0,50,100);
      compare();
      invalidateSmudgeAppend(actual.canvas);
      actual.clearRect(0,0,width,height);
      compare();
      compare(true);
      const emptyCases=[
        {points:[]}, {points:[{x:1,y:2}]}, {opacity:0},
        {points:[{x:42,y:40},{x:42.00001,y:40}]},
        {points:[{x:15,y:50,pressure:0},{x:210,y:50,pressure:0}],
          pressureMapping:{size:[.3,.7],opacity:[.3,.7]}}
      ];
      for(const final of [false,true]) for(const empty of emptyCases){
        compare();
        if(!paintSmudgeAppend(actual,{...stroke,...empty},background,revision,final))
          throw Error('Empty gesture rejected');
        const clean=read(base);
        if(read(actual).some((v,i)=>v!==clean[i])) throw Error('Stale preview pixels');
        actual.fillRect(0,0,width,height);
        if(!paintSmudgeAppend(actual,{...stroke,...empty},()=>null,'blank',final) ||
            read(actual).some(Boolean)) throw Error('Expected transparent buffer');
      }
      stroke.clipPolys=[[{x:0,y:0},{x:40,y:0},{x:40,y:40}]];
      if(paintSmudgeAppend(actual,stroke,background,revision)) throw Error('Selection must fall back');
    }
  }

  return {frames,resets};
}

const source=buildSync({stdin:{contents:['smudgeAppend','smudgeRegion','kuroPreview','strokeCurve','renderQuality']
  .map(name=>"export * from './src/utils/"+name+"'").join(';'),resolveDir:process.cwd()},
  bundle:true,write:false,platform:'browser',format:'iife',globalName:'api'}).outputFiles[0].text;

if(process.versions.electron){
  const {app,BrowserWindow}=require('electron');
  app.setPath('userData',process.env.CELSKETCH_TEST_PROFILE);
  app.whenReady().then(async()=>{
    const win=new BrowserWindow({show:false});
    await win.loadURL('about:blank');
    console.log(await win.webContents.executeJavaScript(source+'\n('+check+')(api)'));
    app.exit(0);
  }).catch(e=>{console.error(e);app.exit(1)});
}else{
  // Optional standalone Skia runner, without Electron.
  const {createCanvas}=require('@napi-rs/canvas');
  global.document={createElement:()=>createCanvas(1,1)};
  console.log(check(new Function(source+'\nreturn api')()));
}
