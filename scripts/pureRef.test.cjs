const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readPureRef}=require('../src/utils/pureRef.ts');

function transform(dx,dy) {
  const bytes=Buffer.alloc(77);
  bytes.writeUInt32BE(80);
  [1,0,0,0,1,0,dx,dy,1].forEach((v,i)=>bytes.writeDoubleBE(v,5+i*8));
  return Buffer.from(bytes.toString('latin1'));
}
async function sample(parent) {
  const SQL=await require('sql.js/dist/sql-wasm-inline.js')();
  const db=new SQL.Database();
  try {
    db.exec('CREATE TABLE items(id,parent,transform); CREATE TABLE images(id,width,height,data); CREATE TABLE items_images(id,image,image_transform)');
    db.run('INSERT INTO items VALUES (1,?,?)',[parent,transform(4,5)]);
    db.run('INSERT INTO items VALUES (2,1,?)',[transform(8,9)]);
    db.run('INSERT INTO images VALUES (1,1,1,?)',[Buffer.from('R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==','base64')]);
    db.run('INSERT INTO items_images VALUES (2,1,?)',[transform(1,2)]);
    const dbBytes=db.export();
    const bytes=Buffer.alloc(dbBytes.length+256);
    bytes.set(dbBytes);
    bytes.set(dbBytes.subarray(0,256),dbBytes.length);
    bytes.set([0,0,0,6,0,50,0,46,0,49]);
    bytes.writeBigUInt64BE(BigInt(dbBytes.length),14);
    return bytes.buffer;
  } finally {db.close()}
}
test('PureRef 2.1 composes nested translations and reads embedded GIF',async()=>{
  const items=await readPureRef(await sample(-1));
  assert.equal(items.length,1);
  const {src,...rect}=items[0];
  assert.match(src,/^data:image\/gif;base64,R0lG/);
  assert.deepEqual(rect,{x:13,y:16,width:1,height:1});
});
test('PureRef rejects broken boards and cyclic parents',async()=>{
  await assert.rejects(readPureRef(new ArrayBuffer(30)),/inválido/);
  await assert.rejects(readPureRef(await sample(2)),/cíclico/);
});
