const { test } = require('node:test');
const assert = require('node:assert/strict');
const { updateLibrary } = require('../src/components/clientLibrary.ts');

function library() {
  return {
    clients: [{ id: 'a', name: 'Arte' }, { id: 'b', name: 'Estudos' }],
    projects: { 'um.cel': 'a', 'dois.cel': 'a', 'tres.cel': 'b', 'solto.cel': '' }
  };
}

test('renomear preserva o ID e todos os vínculos dos projetos', () => {
  const result = updateLibrary(library(), [], { kind: 'rename', id: 'a', name: '  Filmes  ' });
  assert.deepEqual(result.clients, [{ id: 'b', name: 'Estudos' }, { id: 'a', name: 'Filmes' }]);
  assert.deepEqual(result.projects, library().projects);
});

test('mover altera apenas o projeto escolhido e permite voltar à raiz', () => {
  const moved = updateLibrary(library(), [], { kind: 'move', path: 'um.cel', id: 'b' });
  assert.deepEqual(moved, { clients: library().clients, projects: { ...library().projects, 'um.cel': 'b' } });
  const root = updateLibrary(moved, [], { kind: 'move', path: 'um.cel', id: '' });
  assert.deepEqual(root.projects, { ...library().projects, 'um.cel': '' });
});

test('remover uma pasta devolve todos os seus projetos à raiz e preserva os demais', () => {
  const result = updateLibrary(library(), ['um.cel'], { kind: 'remove', id: 'a' });
  assert.deepEqual(result, {
    clients: [{ id: 'b', name: 'Estudos' }],
    projects: { 'um.cel': '', 'dois.cel': '', 'tres.cel': 'b', 'solto.cel': '' }
  });
});

const {folderIndex}=require('../src/components/clientLibrary.ts');
const add=(data,id,name,parentId)=>updateLibrary(data,[],{kind:'create',id,name,parentId});
test('sibling names are unique, matching names in separate branches are allowed',()=>{
  const data=add(add(library(),'x','Personagens','a'),'y','Personagens','b');
  assert.equal(folderIndex(data.clients).paths.get('x'),'Arte / Personagens');
  assert.throws(()=>add(data,'z',' personagens ','a'));
  assert.throws(()=>add(data,'z','Teste','missing'));
});
test('moving a branch preserves projects and rejects cycles',()=>{
  const data=add(add(library(),'x','Serie','a'),'y','Cena','x');
  const move=parentId=>updateLibrary(data,[],{kind:'rename',id:'x',name:'Serie',parentId});
  assert.throws(()=>move('x'));
  assert.throws(()=>move('y'));
  assert.equal(folderIndex(move('b').clients).paths.get('y'),'Estudos / Serie / Cena');
  assert.equal(folderIndex(move('').clients).paths.get('y'),'Serie / Cena');
});
test('removal promotes descendants and projects without merging duplicate folders',()=>{
  const data=add(add(library(),'x','Serie','a'),'y','Cena','x');
  data.projects['test.cel']='x';
  const remove=d=>updateLibrary(d,[],{kind:'remove',id:'x'});
  assert.equal(remove(data).projects['test.cel'],'a');
  assert.equal(folderIndex(remove(data).clients).paths.get('y'),'Arte / Cena');
  assert.throws(()=>remove(add(data,'z','Cena','a')));
});

test('dragging keeps the current name, child hierarchy and assignments',()=>{
  const data=add(library(),'x','Cena','a');
  const move=(d,parentId)=>updateLibrary(d,[],{kind:'reparent',id:'a',parentId});
  const moved=move(data,'b');
  assert.equal(folderIndex(moved.clients).paths.get('x'),'Estudos / Arte / Cena');
  assert.deepEqual(moved.projects,data.projects);
  assert.throws(()=>move(data,'x'));
  assert.throws(()=>move(data,'missing'));
  assert.equal(folderIndex(move(moved,'').clients).paths.get('x'),'Arte / Cena');
});

test('parent without direct projects lists its children and counts nested projects once',()=>{
  const {folderContents}=require('../src/components/clientLibrary.ts');
  const index=folderIndex([{id:'p',name:'Untitled'},{id:'a',name:'Arte',parentId:'p'},
    {id:'b',name:'Estudos',parentId:'p'},{id:'c',name:'Cores',parentId:'a'}]);
  const projects={one:'a',two:'b',three:'c',loose:''};
  const view=(filter,q='')=>folderContents(index,filter,Object.keys(projects),projects,q);
  assert.deepEqual(view('p').folders.map(c=>c.id),['a','b']);
  assert.equal(view('p').counts.get('p'),3);
  assert.equal(view('p').counts.get('a'),2);
  assert.equal(view('p').counts.get(''),1);
  assert.deepEqual(view('p','three').folders.map(c=>c.id),['a']);
  assert.equal(view('p','absent').folders.length,0);
  assert.equal(view('').folders.length,0);
});

test('ordem manual persiste após reabrir, renomear e criar outra pasta', () => {
  const data=library();
  data.clients.push({id:'c',name:'Filha',parentId:'a'});
  const moved=updateLibrary(data,[],{kind:'reparent',id:'a',parentId:'',placement:{anchor:'b',side:'after'}});
  const renamed=updateLibrary(JSON.parse(JSON.stringify(moved)),[],{kind:'rename',id:'a',name:'Aquarela'});
  const result=updateLibrary(renamed,[],{kind:'create',id:'d',name:'Desenho'});
  const {folderIndex}=require('../src/components/clientLibrary.ts');
  assert.deepEqual([...folderIndex(result.clients).paths.keys()],['b','a','c','d']);
  assert.deepEqual(result.projects,data.projects);
  const nested=updateLibrary(result,[],{kind:'reparent',id:'d',parentId:'a',placement:{anchor:'c',side:'before'}});
  assert.deepEqual([...folderIndex(nested.clients).paths.keys()],['b','a','d','c']);
  assert.throws(()=>updateLibrary(nested,[],{kind:'reparent',id:'a',parentId:'',placement:{anchor:'c',side:'after'}}));
});
