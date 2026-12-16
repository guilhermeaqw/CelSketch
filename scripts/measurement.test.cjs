const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createMeasurement } = require('./interaction/measurement.cjs');

function fixture(t, { memory = false, noGPU = false, fail = false, restart = false } = {}) {
  let tick, step = 0;
  const report = { blocks: [] };
  t.mock.method(global, 'setInterval', (callback, ms) => {
    assert.equal(ms, 150);
    tick = callback;
    return 42;
  });
  t.mock.method(global, 'clearInterval', id => {
    assert.equal(id, 42);
    tick = undefined;
  });
  const proc = (pid, type, values) => ({
    pid, type, cpu: { cumulativeCPUUsage: step },
    memory: { workingSetSize: values[step] * 1024 }
  });
  const app = {
    getAppMetrics() {
      const rows = [
        proc(10, 'Browser', [5, 11, 7, 99]),
        proc(20, 'Tab', [10, 25.5, 15, 99])
      ];
      if (!noGPU) rows.push(proc(restart && step ? 31 : 30, 'GPU', [2, 3, 4, 99]));
      return rows;
    }
  };
  let heapReads = 0;
  const js = async script => {
    if (script.includes('function pct')) {
      step = 3;
      tick?.();
      return {};
    }
    if (script.includes('usedJSHeapSize')) {
      assert.equal(step, 2);
      assert.equal(tick, undefined);
      heapReads++;
      return 3145731;
    }
  };
  const pause = async ms => {
    if (ms !== 1200) return;
    step = 1;
    tick();
    if (fail) throw Error('cancelled');
    step = 2;
  };
  if (memory) process.argv.push('--memory');
  try {
    const measurement = createMeasurement({
      app, wc: { getOSProcessId: () => 20 }, js, pause, report, save() {}
    });
    t.after(() => {
      assert.equal(tick, undefined);
      assert.equal(heapReads, Number(memory));
    });
    return { ...measurement, report };
  } finally {
    if (memory) process.argv.pop();
  }
}

test('samples only input and paint, preserves legacy values and precise heap bytes', async t => {
  const { run, report, metrics } = fixture(t, { memory: true });
  assert.deepEqual(metrics(), [0, 0, 10]);
  await run('control', 0);
  const [block] = report.blocks;
  assert.deepEqual(block.workingSetMiB, {
    renderer: { pid: 20, before: 10, peak: 25.5, after: 15 },
    main: { pid: 10, before: 5, peak: 11, after: 7 },
    gpu: { pid: 30, before: 2, peak: 4, after: 4 }
  });
  assert.equal(block.samples, 3);
  assert.equal(block.peak, 26);
  assert.equal(block.MiB, 15);
  assert.equal(block.heapBytes, 3145731);
  assert.equal(block.heapMiB, 3);
  assert.equal(block.mainProcessCpu, 2000);
});

test('no GPU and no memory flag', async t => {
  const { run, report } = fixture(t, { noGPU: true });
  await run('control', 0);
  const [block] = report.blocks;
  assert.equal(block.workingSetMiB.gpu, null);
  assert.equal(block.gpuProcessCpu, null);
  assert.ok(!('heapBytes' in block));
});

test('cancellation releases timer and drops incomplete block', async t => {
  const { run, report } = fixture(t, { fail: true });
  await assert.rejects(run('control', 0), /cancelled/);
  assert.equal(report.blocks.length, 0);
});

test('PID change during timer callback rejects the block', async t => {
  const { run, report } = fixture(t, { restart: true });
  await assert.rejects(run('control', 0), /gpu process changed/);
  assert.equal(report.blocks.length, 0);
});