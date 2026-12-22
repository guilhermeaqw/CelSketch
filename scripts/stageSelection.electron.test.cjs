const {app,BrowserWindow}=require('electron');
const {buildSync}=require('esbuild');
const assert=require('node:assert/strict');
app.setPath('userData',process.env.CELSKETCH_TEST_PROFILE);

function test({combineSelections,isPointInSelection,selectionIntersectsImage,createRoot,createElement,flushSync,useStageSelection,createToolPress}){
  const points=(...pairs)=>pairs.map(([x,y])=>({x,y}));
  const box=(x,y,r,b)=>points([x,y],[r,y],[r,b],[x,b]);
  const rect=box(12,14,28,26);
  const free=points([10,17],[16,11],[25,12],[30,21],[23,29],[14,25]);
  const triangle=points([10,27],[20,10],[30,27]);
  const ellipse=Array.from({length:64},(_,i)=>{
    const a=i*Math.PI/32;
    return {x:20+16*Math.cos(a),y:20+14*Math.sin(a)};
  });
  const gesture=(activeTool,mode='vertical',symmetryMode='vertical')=>({
    activeTool,symmetryMode,symmetrySettings:{mode,x:50,y:40,sectors:4}
  });
  const vertical=gesture('rectselect');
  const failures=[];
  let cases=0;
  function check(name,poly,g,inside,outside,mode='replace',existing=[],existingInverted=false,newInverted=false){
    cases++;
    try {
      const {polys,inverted}=combineSelections(existing,existingInverted,poly,newInverted,mode,120,100,g);
      for(const [expected,samples] of [[true,inside],[false,outside]]){
        for(const [x,y] of samples){
          if(isPointInSelection({x,y},polys,inverted)!==expected)
            failures.push(name+' @ '+x+','+y+' expected '+expected);
        }
      }
      if(!inside.length && (polys.length || inverted)) failures.push(name+' expected empty');
    } catch(e){failures.push(name+' '+e.message)}
  }
  const a=[20,20],v=[80,20],h=[20,60],both=[80,60],center=[50,40];
  check('free lasso',free,gesture('lasso'),[a,v],[h,both,center]);
  check('polygon lasso',triangle,gesture('polylasso','horizontal'),[a,h],[v,both,[12,67]]);
  check('rectangle cross',rect,gesture('rectselect','cross'),[a,v,h,both],[center,[100,20]]);
  check('ellipse',ellipse,gesture('ellipseselect'),[a,v],[[6,8],[94,8],h]);
  check('radial',rect,gesture('rectselect','radial'),
    [a,[70,10],both,[30,70]],[h,v,center]);
  check('overlap union',box(30,14,56,26),vertical,
    [[35,20],[50,20],[65,20]],[[25,20],[75,20]]);
  const island=box(6,40,18,52);
  check('add',rect,vertical,[a,v,[12,46]],[[88,46],center],'add',[island]);
  check('subtract',rect,vertical,[[8,20],[50,20],[92,20]],[a,v,h],
    'subtract',[box(2,6,98,34)]);
  check('add to empty',rect,vertical,[a,v],[center],'add');
  check('subtract from empty',rect,vertical,[],[a,v,center],'subtract');
  check('subtract all',rect,vertical,[],[a,v,center],'subtract',[rect,box(72,14,88,26)]);
  check('wand cross',rect,gesture('magicwand','cross'),[a,v,h,both],[center]);
  check('wand radial',rect,gesture('magicwand','radial'),[a,[70,10],both,[30,70]],[center]);
  check('wand horizontal',rect,gesture('magicwand','horizontal'),[a,h],[v,both]);
  const axis=box(30,14,56,26);
  const wand=gesture('magicwand');
  const across=[[35,20],[50,20],[65,20]];
  check('exterior overlap',axis,wand,[a,v,center],across,'replace',[],false,true);
  check('add exterior',axis,wand,[a,v,center,[50,20]],[[35,20],[65,20]],
    'add',[box(45,10,55,30)],false,true);
  check('subtract exterior',axis,wand,[[35,20],[65,20]],[a,v,center,[50,20]],
    'subtract',[box(45,10,55,30)],true,true);
  check('wand disabled',rect,gesture('magicwand','vertical','none'),[a],[v]);
  check('wand overlap',box(30,14,56,26),gesture('magicwand'),[[35,20],[50,20],[65,20]],[center]);
  check('disabled',rect,gesture('rectselect','cross','none'),[a],[v,h,both]);
  check('no gesture',rect,undefined,[a],[v,h,both]);
  check('inverted base',rect,vertical,[center,[88,46]],[a,v,[12,46]],'subtract',[island],true);
  const full=box(0,0,120,100);
  cases++;
  if(combineSelections([],false,full,false,'replace',120,100,vertical).polys[0]!==full)
    failures.push('Ctrl+A should preserve the full canvas polygon');
  cases++;
  const tiny=box(10,10,11,11);
  const large=combineSelections([],false,tiny,false,'replace',8192,8192,vertical);
  for(const x of [10.5,89.5]){
    if(!isPointInSelection({x,y:10.5},large.polys)) failures.push('small gesture at '+x);
  }
  cases++;
  const overlap=combineSelections([],false,box(47,20,51,24),false,'replace',8192,8192,wand);
  for(const x of [48,50,52]){
    if(!isPointInSelection({x,y:22},overlap.polys)) failures.push('small wand overlap at '+x);
  }
  const ring={polys:[box(5,5,95,95),box(30,30,70,70)],inverted:false};
  const pair=combineSelections([],false,triangle,false,'replace',120,100,vertical);
  for(const [name,selection,image,expected] of [
    ['hole',ring,box(40,40,60,60),false],
    ['gap',pair,box(40,14,60,24),false],
    ['outside triangle',pair,box(71,11,74,14),false],
    ['crossing',pair,box(5,18,95,19),true],
    ['enclosed',pair,box(65,5,95,35),true],
    ['inside',pair,box(79,19,81,21),true]
  ]){
    cases++;
    if(selectionIntersectsImage(selection,image)!==expected) failures.push(name);
  }
  // Mount the real selection hook and route pointer modifiers through the stage.
  const root=createRoot(document.createElement('div'));
  const stroke={tool:'fill',id:'one',color:'#000000',opacity:1,size:1,points:rect};
  const scene={...gesture('magicwand'),canvasWidth:120,canvasHeight:100,
    layers:[{id:'layer',type:'drawing',opacity:1,frames:{1:[stroke]}}],
    activeLayerId:'layer',currentFrame:1,bucketReference:'active',bucketExpand:0,
    bucketTolerance:0,bucketCloseGap:0,activeSwatch:{id:'black'},invertSelectionTrigger:0,
    setActiveSelectionPoly(){}};
  let selection;
  function Harness(){
    selection=useStageSelection({scene});
    return null;
  }
  flushSync(()=>root.render(createElement(Harness)));
  const wandRaster={eco:false};
  function click(name,keys,point,expected){
    cases++;
    const press=createToolPress({scene,selection,gesture:{},blocking:{},surfaces:{},wandRaster});
    flushSync(()=>press(keys,{x:point[0],y:point[1]}));
    const hits=[a,v,center].map(([x,y])=>isPointInSelection({x,y},selection.selectionPolys,selection.lassoInverted));
    if(hits.join()!==expected.join()) failures.push(name+' got '+hits.join());
  }
  click('interior',{},a,[true,true,false]);
  const firstRaster=wandRaster.pixels;
  click('Shift exterior',{shiftKey:true},center,[true,true,true]);
  if(!firstRaster || firstRaster!==wandRaster.pixels) failures.push('wand source was rebuilt');
  click('Ctrl replace',{ctrlKey:true},a,[true,true,false]);
  click('Alt interior',{altKey:true},a,[false,false,false]);
  click('exterior',{},center,[false,false,true]);
  click('Ctrl Shift interior',{ctrlKey:true,shiftKey:true},a,[true,true,true]);
  click('Ctrl Alt exterior',{ctrlKey:true,altKey:true},center,[true,true,false]);
  click('Shift wins over Alt',{shiftKey:true,altKey:true},center,[true,true,true]);
  scene.symmetryMode='none';
  flushSync(()=>root.render(createElement(Harness)));
  click('disabled interior',{},a,[true,false,false]);
  click('disabled exterior',{},center,[false,true,true]);
  root.unmount();
  return {cases,failures};
}

app.whenReady().then(async()=>{
  const src=buildSync({stdin:{resolveDir:process.cwd(),contents:`
    export * from './src/utils/selectionUtils';
    export {createRoot} from 'react-dom/client';
    export {createElement} from 'react';
    export {flushSync} from 'react-dom';
    export {useStageSelection} from './src/components/stage/useStageSelection';
    export {createToolPress} from './src/components/stage/createToolPress';
  `},bundle:true,write:false,
    format:'iife',globalName:'selectionUtils'}).outputFiles[0].text;
  const win=new BrowserWindow({show:false});
  await win.loadURL('about:blank');
  const result=await win.webContents.executeJavaScript(src+';('+test+')(selectionUtils)');
  console.log(result);
  assert.equal(result.failures.length,0);
  app.exit(0);
}).catch(e=>{console.error(e);app.exit(1)});
