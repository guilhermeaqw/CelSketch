'use strict';

// Sent to a dedicated Worker. Deadlines never depend on renderer acknowledgments.
function source() {
  self.onmessage = ({ data: { start, seconds, hz } }) => {
    let batch = 1;
    function pump() {
      while (batch <= seconds * 120) {
        const sent = performance.timeOrigin + performance.now();
        const wait = start + batch * 1000 / 120 - sent;
        if (wait > 0) return setTimeout(pump, Math.ceil(wait));
        self.postMessage({ batch, sent });
        batch++;
      }
    }
    pump();
  };
  self.postMessage('ready');
}

function point(index, hz) {
  const angle = 2 * Math.PI * (index % (5 * hz)) / (5 * hz);
  return { x: 145 * Math.sin(angle), y: 78 * Math.sin(2 * angle),
    pressure: .6 + .35 * Math.cos(3 * angle) };
}

// Executed in the page. Only plain numbers cross IPC after the measurement.
async function measure({ seconds, hz }, source, point) {
  const canvas = document.querySelector('[data-drawing-canvas]');
  const rect = canvas.getBoundingClientRect();
  const origin = performance.timeOrigin;
  const now = () => performance.now();
  const moves = [], frames = [], calls = [];
  const proto = CanvasRenderingContext2D.prototype;
  const originals = {};
  const url = URL.createObjectURL(new Blob(['(' + source + ')()'], { type: 'text/javascript' }));
  const worker = new Worker(url);
  let start, up, raf, downMs, upMs;
  function event(type, index) {
    const p = point(index, hz);
    const e = new PointerEvent(type, {
      pointerId: 91, pointerType: 'pen', isPrimary: true, bubbles: true, cancelable: true,
      button: type === 'pointermove' ? -1 : 0, buttons: type === 'pointerup' ? 0 : 1,
      pressure: type === 'pointerup' ? 0 : p.pressure,
      clientX: rect.left + rect.width / 2 + p.x, clientY: rect.top + rect.height / 2 + p.y
    });
    Object.defineProperty(e, 'timeStamp', { value: start + index * 1000 / hz });
    return e;
  }
  function dispatch(e) {
    const t = now();
    canvas.dispatchEvent(e);
    return now() - t;
  }
  try {
    await new Promise((resolve, reject) => {
      worker.onerror = e => reject(Error(e.message || 'Clock failed'));
      worker.onmessage = ({ data }) => {
        try {
          if (data === 'ready') {
            for (const name of ['getImageData', 'putImageData', 'drawImage']) {
              const original = originals[name] = proto[name];
              proto[name] = function (...args) {
                const t = now();
                const value = original.apply(this, args);
                calls.push({ at: t - start, name, ms: now() - t,
                  pixels: name === 'getImageData' ? value.width * value.height : 0 });
                return value;
              };
            }
            start = now();
            worker.postMessage({ start: origin + start, seconds, hz });
            downMs = dispatch(event('pointerdown', 0));
            return;
          }
          const received = now() - start;
          if (data.batch !== moves.length + 1) throw Error('Missing or unordered input');
          const last = data.batch * (hz / 120);
          const e = event('pointermove', last);
          const samples = hz === 240 ? [event('pointermove', last - 1), e] : [e];
          let consumed = false;
          Object.defineProperty(e, 'getCoalescedEvents', { value: () => {
            consumed = true;
            return samples;
          } });
          moves.push({ received, sent: data.sent - origin - start, ms: dispatch(e), consumed });
          if (last === seconds * hz) resolve();
        } catch (err) { reject(err); }
      };
      function tick() {
        if (start !== undefined) frames.push(now() - start);
        raf = requestAnimationFrame(tick);
      }
      raf = requestAnimationFrame(tick);
    });
    up = now() - start;
    upMs = dispatch(event('pointerup', seconds * hz));
    // Register after dispatch, so the first callback follows synchronous release work.
    const after = [];
    do {
      await new Promise(requestAnimationFrame);
      after.push(now() - start - up);
    } while (after.length < 2 || after.at(-1) < 1000);
    if (!canvas.isConnected) throw Error('Canvas replaced');
    return { moves, frames: frames.filter(t => t < up), calls, downMs, up, upMs, after };
  } finally {
    cancelAnimationFrame(raf);
    worker.terminate();
    URL.revokeObjectURL(url);
    Object.assign(proto, originals);
  }
}

module.exports = { source, point, measure };
