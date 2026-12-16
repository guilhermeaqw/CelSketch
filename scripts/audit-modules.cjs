// Size is a review signal. Static runtime cycles fail the audit.
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const root = path.resolve(__dirname, '..');

function inventory(base) {
  const files = [];
  function visit(dir) {
    for (const item of fs.readdirSync(dir, { withFileTypes: true })) {
      const file = path.join(dir, item.name);
      if (item.isDirectory() && (dir === base ? ['src','electron','scripts'].includes(item.name) : item.name !== 'node_modules')) visit(file);
      if (!item.isFile() || !/\.(?:[cm]?[jt]sx?|css|cpp|html|ps1|cmd)$/i.test(file)) continue;
      const lines = fs.readFileSync(file, 'utf8').trimEnd().split('\n').length;
      files.push({ file: path.relative(base, file).split(path.sep).join('/'), lines });
    }
  }
  visit(base);
  return files;
}

// A value (e.g. a class) can be referenced exclusively in erased type positions.
// Keep unused bindings as static dependencies rather than guessing bundler behavior.
function typeOnlyUses(source, checker) {
  const uses = new Map();
  if (!/\.[cm]?tsx?$/i.test(source.fileName)) return uses;
  const names = new Set();
  for (const node of source.statements) {
    if (!ts.isImportDeclaration(node) || !node.importClause) continue;
    const { name, namedBindings } = node.importClause;
    if (name) names.add(name.text);
    if (!namedBindings) continue;
    if (ts.isNamespaceImport(namedBindings)) names.add(namedBindings.name.text);
    else for (const entry of namedBindings.elements) names.add(entry.name.text);
  }
  function visit(node) {
    if (ts.isImportDeclaration(node)) return;
    if (ts.isIdentifier(node) && names.has(node.text)) {
      const parent = node.parent;
      const symbol = ts.isShorthandPropertyAssignment(parent) ? checker.getShorthandAssignmentValueSymbol(parent)
        : ts.isExportSpecifier(parent) ? checker.getExportSpecifierLocalTargetSymbol(parent)
        : checker.getSymbolAtLocation(node);
      if (symbol && uses.get(symbol) !== false) {
        uses.set(symbol, ts.isPartOfTypeNode(node) || ts.isInTypeQuery(node) ||
          (ts.isExportSpecifier(parent) && ts.isTypeOnlyImportOrExportDeclaration(parent)));
      }
    }
    ts.forEachChild(node, visit);
  }
  if (names.size) visit(source);
  return uses;
}

// Use the checker for ordinary imports of interfaces, including aliases through barrels.
function runtimeEdge(node, checker, typeUses) {
  function hasValue(name) {
    let symbol = checker.getSymbolAtLocation(name);
    if (typeUses.get(symbol)) return false;
    if (symbol?.flags & ts.SymbolFlags.Alias) symbol = checker.getAliasedSymbol(symbol);
    return !symbol || !!(symbol.flags & ts.SymbolFlags.Value);
  }
  if (ts.isImportDeclaration(node)) {
    const clause = node.importClause;
    if (!clause) return true;
    if (clause.isTypeOnly) return false;
    if (clause.name && hasValue(clause.name)) return true;
    const bindings = clause.namedBindings;
    if (!bindings) return false;
    if (ts.isNamespaceImport(bindings)) return !typeUses.get(checker.getSymbolAtLocation(bindings.name));
    return !bindings.elements.length || bindings.elements.some(e => !e.isTypeOnly && hasValue(e.name));
  }
  if (node.isTypeOnly) return false;
  const exports = node.exportClause;
  return !exports || ts.isNamespaceExport(exports) || !exports.elements.length ||
    exports.elements.some(e => !e.isTypeOnly && hasValue(e.name));
}

function dependencyGraph(base, files) {
  const paths = files.map(entry => entry.file).filter(file =>
    /\.[cm]?[jt]sx?$/i.test(file) && !/\.d\.[cm]?ts$/i.test(file)).sort();
  const graph = new Map(paths.map(file => [file, []]));
  const options = {
    allowJs: true, noEmit: true, noLib: true, types: [], jsx: ts.JsxEmit.Preserve,
    module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler
  };
  const canonical = ts.createGetCanonicalFileName(ts.sys.useCaseSensitiveFileNames);
  const names = new Map(paths.map(file => [canonical(path.resolve(base, file)), file]));
  const cache = ts.createModuleResolutionCache(base, canonical, options);
  function resolve(specifier, from) {
    if (!specifier.startsWith('.')) return;
    return ts.resolveModuleName(specifier, from, options, ts.sys, cache).resolvedModule;
  }
  const host = ts.createCompilerHost(options);
  // Only follow local files. Avoid loading the application's dependency tree.
  host.resolveModuleNames = (specifiers, from) => specifiers.map(name => resolve(name, from));
  const program = ts.createProgram(paths.map(file => path.resolve(base, file)), options, host);
  const checker = program.getTypeChecker();
  for (const [file, edges] of graph) {
    const source = program.getSourceFile(path.resolve(base, file));
    const typeUses = typeOnlyUses(source, checker);
    function add(literal) {
      if (!literal || !ts.isStringLiteralLike(literal)) return;
      const resolved = resolve(literal.text, source.fileName);
      const target = resolved && names.get(canonical(path.normalize(resolved.resolvedFileName)));
      if (target) edges.push({target, line: source.getLineAndCharacterOfPosition(literal.getStart(source)).line + 1});
    }
    function visit(node) {
      if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
        if (node.moduleSpecifier && runtimeEdge(node, checker, typeUses)) add(node.moduleSpecifier);
        return;
      }
      if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference)) {
        if (!node.isTypeOnly) add(node.moduleReference.expression);
        return;
      }
      // A require inside a callback, like import(), is not a static initialization edge.
      if (ts.isFunctionLike(node) || ts.isTypeNode(node)) return;
      if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) &&
          node.expression.text === 'require' && node.arguments.length === 1 &&
          !checker.getSymbolAtLocation(node.expression)?.declarations?.length) add(node.arguments[0]);
      ts.forEachChild(node, visit);
    }
    visit(source);
  }
  return graph;
}

// Report back edges with their actual import sites, without enumerating every possible path.
function findCycles(base = root, files = inventory(base)) {
  const graph = dependencyGraph(base, files);
  const seen = new Set(), active = new Map(), chain = [], cycles = [];
  function walk(file) {
    seen.add(file);
    active.set(file, chain.length);
    for (const {target, line} of graph.get(file)) {
      chain.push(file + ':' + line);
      if (active.has(target)) cycles.push([...chain.slice(active.get(target)), target].join(' -> '));
      else if (!seen.has(target)) walk(target);
      chain.pop();
    }
    active.delete(file);
  }
  for (const file of graph.keys()) if (!seen.has(file)) walk(file);
  return cycles;
}

module.exports = { findCycles, inventory };
if (require.main === module) {
  const files = inventory(root);
  files.sort((a, b) => b.lines - a.lines);
  for (const {file, lines} of files) {
    if (lines <= 300) break;
    const level = lines > 1000 ? 'priority' : lines >= 500 ? 'review' : 'check';
    console.log(level.padEnd(9), String(lines).padStart(5), file);
  }
  const cycles = findCycles(root, files);
  for (const cycle of cycles) console.error('Static cycle:', cycle);
  console.log(files.length, 'files checked,', cycles.length, 'static cycles');
  if (cycles.length || files.some(({ lines }) => lines > 300)) process.exitCode = 1;
}
