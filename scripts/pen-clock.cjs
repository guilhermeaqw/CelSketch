'use strict';
// The event source runs independently of the rendering thread. Measure delivery
// gaps on the receiver, and queue delay from the sender's monotonic timestamp.
module.exports = async function installClock() {
  const url = URL.createObjectURL(new Blob([`
    onmessage = ({data: count}) => {
      let index = 0;
      const timer = setInterval(() => {
        postMessage({ index: ++index, sent: performance.timeOrigin + performance.now() });
        if (index === count) clearInterval(timer);
      }, 8);
    };
    postMessage('ready');
  `], {type:'text/javascript'}));
  const worker = new Worker(url);
  try {
    await new Promise((resolve,reject) => {
      worker.onmessage = resolve;
      worker.onerror = () => reject(Error('Cannot start input clock'));
    });
  } finally { URL.revokeObjectURL(url); }
  window.qaMoves = (count, sample) => new Promise((resolve,reject) => {
    let seen = 0;
    worker.onerror = () => reject(Error('Input clock stopped'));
    worker.onmessage = ({data}) => {
      if (data.index !== ++seen) return reject(Error('Lost input sample'));
      const lag = performance.timeOrigin + performance.now() - data.sent;
      sample(seen, Math.max(0,lag));
      if (seen === count) resolve();
    };
    worker.postMessage(count);
  });
};
