module.exports = async function verifyMonitor({js, wait, stack, pause}) {
    await js("window.dispatchEvent(new Event('celsketch:monitor'))");
    await wait("!!document.querySelector('.perf-monitor')");
    if (stack > 100) {
      await js("document.querySelector('.layer-block:last-child .layer-entry:last-child').scrollIntoView()");
      await wait("!!document.querySelector('.layer-block:last-child .layer-entry:last-child .layer-preview')");
      const mounted = await js("document.querySelectorAll('.panel-layers .layer-preview').length");
      if (!mounted || mounted >= stack) throw Error('Unexpected mounted previews: '+mounted);
    }
    await js("Array.from(document.querySelectorAll('.perf-monitor button')).find(b=>b.textContent.includes('Detalhes'))?.click()");
    await pause(5800);
    const stats = await js("Array.from(document.querySelectorAll('.perf-monitor output'),o=>o.innerText)");
    if (stats.length !== 5 || [0,1,2,4].some(i=>!Number.isFinite(parseFloat(stats[i]))))
      throw Error('Missing diagnostic samples: '+stats);
    console.log('Monitor', stats);
    await js("document.querySelector('.perf-monitor button').click()");
    await wait("!document.querySelector('.perf-monitor')");
    await pause(5200);
};
