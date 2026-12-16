const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { findCycles } = require('./audit-modules.cjs');

function fixture(t, files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cel-modules-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  for (const [name, text] of Object.entries(files)) {
    const file = path.join(root, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
  }
  return root;
}

test('project has no static runtime cycles', () => {
  const cycles = findCycles();
  assert.deepEqual(cycles, [], cycles.join('\n'));
});

test('CLI rejects a cycle through named and star reexports, directory index and .js mapping', t => {
  const root = fixture(t, {
    'src/a.tsx': "import { b } from './barrel'; export const a = () => b;",
    'src/barrel/index.ts': "// public API\nexport * from '../middle.js';",
    'src/middle.ts': "export { value as b } from './z';",
    'src/z.ts': "import { a } from './a'; export const value = () => a;",
    'scripts/audit-modules.cjs': fs.readFileSync(require.resolve('./audit-modules.cjs'))
  });
  const result = spawnSync(process.execPath, ['scripts/audit-modules.cjs'], {
    cwd: root, encoding: 'utf8',
    env: { ...process.env, NODE_PATH: path.dirname(path.dirname(require.resolve('typescript/package.json'))) }
  });
  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stderr, /src\/a.tsx:1 -> src\/barrel\/index.ts:2 -> src\/middle.ts:1 -> src\/z.ts:1 -> src\/a.tsx/);
});

test('side effects, namespace reexports, self edges and top-level require count', t => {
  const root = fixture(t, {
    'src/a.ts': "import './b'; export const a = 1;",
    'src/b.ts': "export * as group from './a';",
    'electron/self.ts': "import './self';",
    'scripts/a.cjs': "const dep = require('./b.cjs');",
    'scripts/b.cjs': "module.exports = require('./a.cjs');"
  });
  assert.deepEqual(findCycles(root), [
    'electron/self.ts:1 -> electron/self.ts',
    'scripts/a.cjs:1 -> scripts/b.cjs:1 -> scripts/a.cjs',
    'src/a.ts:1 -> src/b.ts:1 -> src/a.ts'
  ]);
});

test('no runtime edges for erased types, declarations, lazy imports, comments and shadowed require', t => {
  const root = fixture(t, {
    'src/a.ts': `
      import type { T } from './b';
      import { type T as X } from './b';
      import { T as Y } from './b';
      export type * from './b';
      export { type T as Z } from './b';
      export { T as Alias } from './b';
      export type Data = X | Y | T;
      // import './b'
      const text = "export * from './b'";
      const require = (name: string) => name;
      require('./b');
      export const lazy = () => import('./b');
      import './only';
    `,
    'src/b.ts': "import './a'; export interface T { x: number }",
    'src/only.d.ts': "import './a';",
    'scripts/a.cjs': "module.exports = () => require('./b.cjs');",
    'scripts/b.cjs': "require('./a.cjs');",
    'dist/generated.js': "import './generated.js';"
  });
  assert.deepEqual(findCycles(root), []);
});

test('mixed type and value specifiers still block a runtime cycle', t => {
  const root = fixture(t, {
    'src/a.ts': "import { type T, x } from './b'; export const y: T = x;",
    'src/b.ts': "export { type T, x } from './c';",
    'src/c.ts': "import './a'; export type T = number; export const x = 1;"
  });
  assert.equal(findCycles(root).length, 1);
});

test('a class used only as a type is erased, extending it at runtime is not', t => {
  const root = fixture(t, {
    'src/a.ts': "import { Base } from './b'; export type Data = { item: Base, ctor: typeof Base };",
    'src/b.ts': "import './a'; export class Base {}"
  });
  assert.deepEqual(findCycles(root), []);
  fs.writeFileSync(path.join(root, 'src/a.ts'), "import { Base } from './b'; export class Child extends Base {}");
  assert.equal(findCycles(root).length, 1);
});

test('large modules require a documented responsibility review', () => {
  const {inventory} = require('./audit-modules.cjs');
  const files = inventory(path.resolve(__dirname,'..'));
  const unreviewed = files.filter(({lines}) => lines >= 500);
  assert.deepEqual(unreviewed, [], 'Extract a responsibility or document the reviewed exception: '+JSON.stringify(unreviewed));
});
