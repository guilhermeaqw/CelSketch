const assert = require('node:assert/strict');

// Sample the renderer working set, including startup in the session peak.
function monitorMemory(app, wc) {
  let peakMiB = 0;
  let current;
  function sample() {
    const pid = wc.getOSProcessId();
    const renderer = app.getAppMetrics().find(p => p.pid === pid);
    if (!renderer) return;
    const mib = renderer.memory.workingSetSize / 1024;
    peakMiB = Math.max(peakMiB, mib);
    if (current) {
      current.startMiB ??= mib;
      current.endMiB = mib;
      current.peakMiB = Math.max(current.peakMiB, mib);
      current.total += mib;
      current.samples++;
    }
  }
  const interval = setInterval(sample, 50);
  return {
    get peakMiB() { return peakMiB; },
    begin() {
      current = { peakMiB: 0, total: 0, samples: 0 };
      sample();
    },
    end() {
      sample();
      const { startMiB, endMiB, peakMiB, total, samples } = current;
      current = undefined;
      assert.ok(samples, 'No renderer memory samples');
      return { startMiB, endMiB, deltaMiB: endMiB - startMiB, meanMiB: total / samples, peakMiB, samples };
    },
    stop() { clearInterval(interval); }
  };
}

module.exports = monitorMemory;
