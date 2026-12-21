const {test}=require('node:test');
const assert=require('node:assert/strict');
const {updateLibrary,folderIndex}=require('../src/components/clientLibrary.ts');
const {commissionRows,totals}=require('../src/components/commissionModel.ts');
const setup=mode=>{
 const data={clients:[{id:'a',name:'Pack'},{id:'b',name:'Sub',parentId:'a'}],projects:{art:'a',cover:'b',outside:''}};
 return updateLibrary(data,[],{kind:'rename',id:'a',name:'Pack',commission:{mode,rate:15,currency:'USD'}});
};
function summary(data,groups=new Map()){
 const {byId}=folderIndex(data.clients);
 return totals(byId.get('a').commission,commissionRows('a',byId,data.projects,groups,{'file:art':{ms:1800000}}));
}
test('one price per file, completed work survives folder edits and reparenting',()=>{
 let data=setup('project');
 assert.equal(summary(data).total,30);
 data=updateLibrary(data,[],{kind:'complete',id:'a',path:'art'});
 data=updateLibrary(data,[],{kind:'rename',id:'a',name:'New'});
 data=updateLibrary(data,[],{kind:'reparent',id:'a',parentId:''});
 assert.equal(summary(data).done,15);
 data=updateLibrary(data,[],{kind:'rename',id:'b',name:'Sub',commission:{mode:'hour',rate:10,currency:'BRL'}});
 assert.equal(summary(data).total,15);
 data=updateLibrary(data,[],{kind:'complete',id:'a',path:'art'});
 assert.equal(summary(data).done,0);
});
test('hourly estimates include partial hours without requiring completion',()=>{
 assert.equal(summary(setup('hour')).total,7.5);
});
test('items count tasks across boards',()=>{
 const groups=new Map([['b',[{lists:[{tasks:[{done:true},{done:false}]}]}]]]);
 assert.deepEqual(summary(setup('item'),groups),{total:30,done:15,ms:0});
});

test('override a single file, change default, reset and preserve completion',()=>{
 let data=setup('project');
 const apply=action=>{data=updateLibrary(data,[],{id:'a',...action})};
 apply({kind:'price',path:'art',price:22.50});
 apply({kind:'complete',path:'art'});
 assert.equal(summary(data).total,37.5);
 assert.equal(summary(data).done,22.5);
 apply({kind:'rename',name:'Pack',commission:{mode:'project',currency:'USD',rate:20}});
 assert.equal(summary(data).total,42.5);
 apply({kind:'price',path:'art',price:null});
 assert.equal(summary(data).total,40);
 assert.equal(summary(data).done,20);
});
