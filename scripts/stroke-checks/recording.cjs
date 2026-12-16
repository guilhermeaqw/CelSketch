const path = require('node:path');

async function checkRecording({ js, pause, getSavedCount, draw, profile }) {
  await js('window.alert=msg=>{window.err=msg};void 0');
  async function exportRec(){
    await pause(300);
    await js("document.querySelector('.scene-actions button[data-recording]').click()");
    await pause(180);
    const prev=getSavedCount();
    await js("Array.from(document.querySelectorAll('.rec-actions button')).find(b=>b.textContent.includes('Exportar timelapse')).click()");
    await pause(600);
    await js("document.querySelector('.rec-studio footer button').click()");
    for(let i=0;i<100&&getSavedCount()===prev;i++){
      await pause(120);
      const err=await js('window.err');
      if(err)throw Error(err);
    }
    if(getSavedCount()===prev)throw Error('Timeout');
  }
  await draw(1);await exportRec();
  for(let k=2;k<=30;k++)await draw(k);
  await exportRec();

  const {execFileSync}=require('node:child_process');
  for(const [i,count] of [1,30].entries()){
    const file=path.join(profile,'rec-'+(i+1)+'.mp4');
    const stream=JSON.parse(execFileSync('ffprobe',['-v','error','-count_frames','-show_streams','-of','json',file])).streams[0];
    if(stream.codec_name!=='h264'||Number(stream.nb_read_frames)!==count||Math.abs(Number(stream.duration)-Math.max(1,count/15))>.001)throw Error('Invalid MP4 '+file);
    console.log('MP4 OK',count,stream.width,stream.height);
  }
}

module.exports = { checkRecording };
