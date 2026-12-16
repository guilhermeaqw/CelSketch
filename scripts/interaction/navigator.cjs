module.exports = async function navigatorTest({ js, wait, click, pause }) {
  await click('.menu-btn[data-action="view"]');
  await wait('(()=>{const b=Array.from(document.querySelectorAll(".dropdown-item")).find(b=>b.innerText.trim().startsWith("Painéis"));if(b){b.click();return true}})()');
  await wait('!!document.querySelector("[data-panel-toggle=navigator]")');
  const result = await js(`(async()=>{
    const start=performance.now();
    let last=start, worst=0, shown=null;
    document.querySelector('[data-panel-toggle=navigator]').click();
    for(let i=0;i<1000;i++){
      await new Promise(requestAnimationFrame);
      const t=performance.now();
      worst=Math.max(worst,t-last);
      last=t;
      const c=document.querySelector('.panel-navigator canvas');
      if(c && c.clientWidth>0) {
        shown ??= t-start;
        if(c.getAttribute("aria-busy")!=="true" && (c.width!==300 || c.height!==150)){
          const bytes=c.getContext('2d').getImageData(0,0,c.width,c.height).data;
          let hash=0;
          for(const v of bytes) hash=(Math.imul(hash,31)+v)>>>0;
          return {shown, worst, complete:t-start, hash, width:c.width, height:c.height};
        }
      }
    }
  })()`);
  console.log('Navigator',result);
  if(!result?.hash)throw Error('Navigator missing or empty');
  await js("if(document.querySelector('[data-panel-toggle=navigator]'))document.querySelector('.menu-btn[data-action=view]').click();void 0");
  await pause(100);
};
