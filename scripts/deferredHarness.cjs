const { readFileSync } = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

// Relógio/timers/idle falsos compartilhados pelos testes de trabalho adiado.
// O módulo real roda no sandbox, então __celsketchDrawing e os timers são
// exatamente os que o código de produção enxerga.
function harness() {
  let now = 0, seq = 0;
  const timers = new Map(), idles = new Map(), frames = new Map();
  const sandbox = {
    performance: { now: () => now },
    setTimeout(fn, delay = 0) { timers.set(++seq, { fn, at: now + delay }); return seq; },
    clearTimeout(id) { timers.delete(id); },
    requestIdleCallback(fn, opts) { idles.set(++seq, { fn, timeout: opts?.timeout }); return seq; },
    cancelIdleCallback(id) { idles.delete(id); },
    requestAnimationFrame(fn) { frames.set(++seq, fn); return seq; },
    cancelAnimationFrame(id) { frames.delete(id); },
    console
  };
  sandbox.globalThis = sandbox;
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  function load(file, mocks = {}) {
    const source = readFileSync(require.resolve(file), 'utf8');
    const { outputText } = ts.transpileModule(source, { fileName: file, compilerOptions: {
      target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX
    }});
    const exports = {};
    const deferred = () => load('../src/utils/deferredWork.ts');
    const wrapped = new vm.Script('(function(exports, require) {\n' + outputText + '\n})', { filename: file });
    wrapped.runInContext(sandbox)(exports, name =>
      name in mocks ? mocks[name] : name.endsWith('deferredWork') ? deferred() : {});
    return exports;
  }
  function advance(ms) {
    const target = now + ms;
    for (;;) {
      const due = [...timers].filter(([, t]) => t.at <= target).sort((a, b) => a[1].at - b[1].at)[0];
      if (!due) break;
      timers.delete(due[0]);
      now = due[1].at;
      due[1].fn();
    }
    now = target;
  }
  function idle(budget = 10, didTimeout = false) {
    const callbacks = [...idles.values()];
    idles.clear();
    callbacks.forEach(({ fn }) => fn({ didTimeout, timeRemaining: () => budget }));
  }
  function flushFrames() {
    const callbacks = [...frames.values()];
    frames.clear();
    callbacks.forEach(fn => fn());
  }
  return { sandbox, timers, idles, frames, load, advance, idle, flushFrames, now: () => now };
}


module.exports = { harness };
