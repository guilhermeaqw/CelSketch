const {app,BrowserWindow,ipcMain}=require('electron');
const path=require('node:path');
const assert=require('node:assert/strict');
if(process.env.CELSKETCH_TEST_PROFILE)app.setPath('userData',process.env.CELSKETCH_TEST_PROFILE);
const src='data:image/svg+xml,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="160" height="120"><rect width="160" height="120" fill="blue"/></svg>');
const image={kind:'image',id:'a',x:100,y:110,w:160,h:120,src};
const board={items:[image,{...image,id:'b',x:430,groupId:'g'}],groups:[{id:'g',name:'Estudo',color:'#996688'}]};
const sent=[];
let closes=0;
ipcMain.handle('ref:closePopout',()=>{closes++;return {ok:true}});
ipcMain.handle('ref:getBoardState',()=>({scene:'A',json:JSON.stringify(board)}));
ipcMain.handle('ref:setBoardState',(_,json,scene)=>{sent.push({scene,data:JSON.parse(json)});return {ok:sent.length!==1}});
let lists=0;
let emptyOnce=false;
ipcMain.handle('ref:listRecentProjects',(_,after)=>{
 if(emptyOnce){emptyOnce=false;return []}
 lists++;
 return (after?[4]:[1,2,3]).map(i=>({id:String(i),name:'Projeto '+i,count:1,cover:src,extras:[src,src]}));
});
ipcMain.handle('ref:loadRecentProject',()=>({items:[image],groups:[]}));
async function check(){
 const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
 const find=s=>document.querySelector(s);
 const button=t=>[...document.querySelectorAll('button')].find(b=>b.innerText.includes(t));
 const verify=(test,msg)=>{if(!test)throw Error(msg)};
 for(let n=0;n<50&&!find('[data-ref-item=a]');n++)await wait(100);
 verify(find('[data-ref-item=a]'),'missing image');
 verify(!find('.ref-recent button.ref-card'),'do not preload a collapsed picker');
 find('[title="Desenhar"]').click();
 await wait(60);
 const simulate=(node,x,y,endX,endY)=>{
   let id;
   node.setPointerCapture=p=>{id=p};
   node.hasPointerCapture=p=>id===p;
   for(const [type,cx,cy] of [['pointerdown',x,y],['pointermove',endX,endY],['pointerup',endX,endY]]){
     node.dispatchEvent(new PointerEvent(type,{clientX:cx,clientY:cy,bubbles:true,button:0,isPrimary:true,pointerId:12,pointerType:'pen'}));
   }
 };
 const a=find('[data-ref-item=a]'),r=a.getBoundingClientRect();
 simulate(find('.ref-board > svg'),r.left+20,r.top+50,r.left+140,r.top+50);
 await wait(500);
 verify(a.querySelectorAll('svg path').length===1,'attached annotation');
 verify(find('.ref-sync-warning button'),'retry unavailable');
 find('.ref-sync-warning button').click();
 await wait(120);
 verify(!find('.ref-sync-warning'),'retry failed');
 find('[title="Apagar marcações"]').click();
 await wait(70);
 simulate(find('.ref-board > svg'),r.left+80,r.top+10,r.left+80,r.top+100);
 await wait(280);
 verify(a.querySelectorAll('svg path').length===2,'partial erase');
 find('.ref-tools button').click();await wait(70);
 const b=find('[data-ref-item=b]').getBoundingClientRect();
 simulate(a,r.left+30,r.top+40,b.left+30,b.top+40);
 await wait(290);
 verify(find('.ref-group-frame__title').textContent.includes('(2)'),'drag into group');
 verify(!find('.ref-recent').open,'recent boards should start collapsed on a populated board');
 const beforePicker=a.getBoundingClientRect();
 find('.ref-recent summary').click();await wait(100);
 verify(find('.ref-recent').open,'recent boards should open');
 verify(document.querySelectorAll('.ref-recent button.ref-card').length===3,'recent boards');
 const first=find('.ref-recent button.ref-card');
 const card=first.getBoundingClientRect();
 verify(card.width>0 && card.height>0 && first.contains(document.elementFromPoint(card.x+card.width/2,card.y+card.height/2)),'unreachable project');
 verify(Math.abs(a.getBoundingClientRect().top-beforePicker.top)<2,'opening the picker shifted the board');
 const click=HTMLInputElement.prototype.click;
 try{
   HTMLInputElement.prototype.click=function(){
     const dt=new DataTransfer();
     const payload={layers:[],referenceBoard:{items:[{kind:'text',text:'Estudo',id:'note',x:0,y:0,w:100,h:90}],groups:[]}};
     dt.items.add(new File([JSON.stringify(payload)],'Fonte.celsketch'));
     this.files=dt.files;
     this.dispatchEvent(new Event('change'));
   };
   button('Escolher arquivo').click();
 }finally{HTMLInputElement.prototype.click=click}
 await wait(250);
 verify(find('dialog[open]') && document.querySelectorAll('[data-ref-item]').length===2,'file preview before merge');
 find('dialog button[aria-label]').click();await wait(80);
 find('.ref-recent summary').click();await wait(80);
 find('[aria-label="Próximos projetos"]').click();await wait(100);
 verify(find('.ref-recent strong').textContent==='Projeto 4','next project');
 find('[aria-label="Projetos anteriores"]').click();await wait(100);
 find('.ref-recent button.ref-card').click();await wait(80);
 await wait(160);
 verify(find('dialog[open]'),'preview');
 verify(document.querySelectorAll('[data-ref-item]').length===2,'overwrote current board');
 find('dialog button[aria-label]').click();await wait(80);
 find('.ref-recent summary').click();await wait(80);
 find('.ref-recent button.ref-card').click();await wait(80);
 button('Importar e mesclar').click();await wait(500);
 verify(document.querySelectorAll('[data-ref-item]').length===3,'merge');
 const current=()=>find('[data-ref-item=a]').getBoundingClientRect();
 const rect=current(),x=rect.left+20,y=rect.top+15;
 find('.ref-board').dispatchEvent(new WheelEvent('wheel',{clientX:x,clientY:y,deltaY:-120,bubbles:true,cancelable:true}));
 await wait(550);
 const after=current();
 verify(after.width>rect.width && Math.abs(after.left+20*after.width/rect.width-x)<2 &&
   Math.abs(after.top+15*after.height/rect.height-y)<2,'zoom anchor '+JSON.stringify([rect,after]));
 const pan=(type,id,x,y)=>a.dispatchEvent(new PointerEvent(type,{clientX:x,clientY:y,pointerId:id,button:1,bubbles:true,cancelable:true}));
 pan('pointerdown',19,70,90);
 pan('pointermove',19,110,120);
 pan('pointerup',20,40,80);
 verify(Math.abs(current().left-after.left-40)<1,'pan ignored or wrong pointer');
 pan('pointerup',19,135,130);
 await wait(200);
 verify(Math.abs(current().left-after.left-65)<1 && Math.abs(current().top-after.top-40)<1,'pan release');
 const space=type=>window.dispatchEvent(new KeyboardEvent(type,{key:' ',code:'Space',bubbles:true,cancelable:true}));
 space('keydown');await wait(40);
 const initial=current();
 simulate(find('.ref-group-frame__title'),50,50,80,30);
 space('keyup');await wait(220);
 verify(Math.abs(current().left-initial.left-30)<1 && Math.abs(current().top-initial.top+20)<1,'space pan over group');
 return true;
}
app.whenReady().then(async()=>{
 const win=new BrowserWindow({show:false,width:850,height:680,webPreferences:{
   backgroundThrottling:false,preload:path.resolve('dist-electron/preload.js')}});
 await win.loadFile(path.resolve('dist/index.html'),{query:{mode:'reference'}});
 const result=await win.webContents.executeJavaScript('('+check+')().catch(e=>e.stack)');
 assert.equal(result,true);
 await win.webContents.executeJavaScript(`for(const repeat of [false,true]){
   window.dispatchEvent(new KeyboardEvent('keydown',{key:'r',code:'KeyR',altKey:true,repeat}));
 }`);
 for(let n=0;n<20&&!closes;n++)await new Promise(r=>setTimeout(r,20));
 assert.equal(closes,1,'Alt+R closes the board once, without recentering');
 assert.ok(lists>=3,"refresh on expand");
 emptyOnce=true;
 const recovered=await win.webContents.executeJavaScript(`(async()=>{
   const find=s=>document.querySelector(s);
   const wait=()=>new Promise(r=>setTimeout(r,150));
   find('.ref-recent summary').click();await wait();
   const retry=find('.ref-list-message button');
   if(!retry)return false;
   retry.click();await wait();
   return document.querySelectorAll('.ref-recent button.ref-card').length===3;
 })()`);
 assert.ok(recovered,'retry should restore the gallery');
 assert.ok(sent.every(entry=>entry.scene==='A'));
 const a=sent.at(-1).data.items.find(i=>i.id==='a');
 assert.equal(a.src,src);
 assert.equal(a.marks.length,2);
 assert.equal(a.groupId,'g');
 const {screen}=require('electron');
 const displays=screen.getAllDisplays();
 if(displays.length>=2){
   const {referencePlacements,referenceBounds}=require('../dist-electron/referencePlacement.js');
   const db=referencePlacements(path.join(app.getPath('userData'),'test-positions.json'));
   const [one,two]=displays;
   const monitor=()=>screen.getDisplayMatching(win.getNormalBounds()).id;
   db.select('A','a.celsketch',()=>{});
   win.setBounds({x:two.workArea.x+50,y:two.workArea.y+50,width:500,height:420});
   assert.equal(monitor(),two.id);
   for(const [id,display,data] of [['B',one,{items:[],groups:[]}],['A',two,sent.at(-1).data]]){
     db.select(id,id.toLowerCase()+'.celsketch',()=>db.remember(win,monitor()));
     win.setBounds(referenceBounds(db.current(),displays,one));
     win.webContents.send('ref:boardUpdated',JSON.stringify(data),id);
     await new Promise(resolve=>setTimeout(resolve,300));
     assert.equal(monitor(),display.id);
     assert.equal(await win.webContents.executeJavaScript("document.querySelectorAll('[data-ref-item]').length"),data.items.length);
   }
   console.log('Two displays OK');
 }
 win.setSize(544,632);
 win.webContents.send('ref:boardUpdated',JSON.stringify({items:[],groups:[]}),'empty');
 const opened=await win.webContents.executeJavaScript(`(async()=>{
   const wait=()=>new Promise(r=>setTimeout(r,80));
   for(let i=0;i<30&&!document.querySelector('.ref-start .ref-card');i++)await wait();
   const cards=document.querySelectorAll('.ref-start .ref-card');
   if(cards.length!==3||document.querySelectorAll('.ref-card img').length!==9)return false;
   if(document.body.innerText.includes('PureRef'))return false;
   document.querySelector('.ref-library-title button').click();await wait();
   if(!document.querySelector('.ref-browse'))return false;
   cards[1].click();await wait();
   return !!document.querySelector('[data-ref-item]')&&!document.querySelector('dialog[open]');
 })()`);
 assert.ok(opened,'open recent references with one click on an empty board');
 console.log('Reference board gestures and sync OK');
 app.exit(0);
}).catch(e=>{console.error(e);app.exit(1)});
