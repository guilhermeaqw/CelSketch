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
