// Run with node_modules/.bin/electron scripts/qa-stamp-files.cjs (requires ffmpeg and ffprobe).
const {app, BrowserWindow} = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');

async function render(width, height, count, fps) {
  // Capture only the save dialogs and filesystem boundary. Use the actual encoders.
  const files = {};
  window.harmonyAPI = {
    pickDirectory: async () => ({dirPath:'qa'}),
    openPath: async () => {},
    writeFrameToDir: async (_, name, url) => {
      files[name] = url.split(',')[1];
      return {ok:true};
    },
    saveBinaryFile: async (name, label, extensions, bytes) => {
      if (!bytes.length) throw Error('Empty save: '+name);
      let binary = '';
      for (const byte of bytes) binary += String.fromCharCode(byte);
      files[name] = btoa(binary);
      return {filePath:name};
    }
  };
  const tile = document.createElement('canvas');
  tile.width = tile.height = 64;
  const ctx = tile.getContext('2d');
  function tip(color, left = 0) {
    ctx.clearRect(0,0,64,64);
    ctx.fillStyle = color;
    ctx.fillRect(left,0,64-left,64);
    return tile.toDataURL();
  }
  const stamp = {
    frames:[tip('#f00'),tip('#00f')], durations:[125,125], speed:1, spacing:100,
    overlays:[{frames:[tip('#0f0',32)], durations:[125], speed:1, spacing:100, weight:0.5}]
  };
  const frames = {};
  const curve = [1/3,2/3];
  for (let i=0; i<count; i++) {
    frames[i+1] = [{
      tool:'brush', preset:'sai_pen', size:64, minSizeRatio:1, opacity:1, color:'#111111',
      pressureMapping:{stamp, size:curve, opacity:curve},
      points:[{x:width/2,y:height/2,pressure:1,elapsedMs:i*1000/fps}]
    }];
  }
  const layers = [{id:'qa', type:'drawing', visible:true, opacity:1, frames}];
  const args = [layers,1,count,fps,width,height,'stamp'];
  for (const run of [
    () => qa.exportPngSequence(layers,1,count,width,height,'stamp'),
    () => qa.exportGifAnimation(...args),
    () => qa.exportVideoAnimation(...args)
  ]) {
    const result = await run();
    if (result.error || result.canceled) throw Error(JSON.stringify(result));
  }
  if (!files['stamp.mp4']) throw Error('Expected a decodable MP4 before fallback test');
  // Simulate empty AVC output and a VP9 startup failure. WebM still records normally.
  const Native = window.MediaRecorder;
  try {
    window.MediaRecorder = class extends Native {
      start(...options) {
        if (this.mimeType.startsWith('video/mp4') && this.mimeType.includes('vp9'))
          throw new DOMException('QA MP4 startup failure', 'NotSupportedError');
        super.start(...options);
      }
      constructor(stream, options) {
        super(stream, options);
        if (options.mimeType.startsWith('video/mp4'))
          this.addEventListener('dataavailable', event => event.stopImmediatePropagation());
      }
    };
    await qa.exportVideoAnimation(...args);
    if (!files['stamp.webm']) throw Error('Empty MP4 did not trigger WebM fallback');
  } finally {
    window.MediaRecorder = Native;
  }
  return files;
}

const width = 320, height = 240, count = 8, fps = 8;
function verify(file, indices) {
  const options = {windowsHide:true, timeout:10000, maxBuffer:4*1024*1024};
  const info = JSON.parse(execFileSync('ffprobe', ['-v','error','-select_streams','v:0',
    '-show_entries','stream=codec_name,width,height','-of','json',file],options)).streams[0];
  assert.deepEqual([info.width, info.height], [width,height]);
  const pixels = execFileSync('ffmpeg', ['-v','error','-xerror','-i',file,'-map','0:v:0',
    '-fps_mode','passthrough','-pix_fmt','rgb24','-f','rawvideo','pipe:1'],options);
  const stride = width*height*3;
  assert.equal(pixels.length/stride, indices.length, file+' decoded frame count');
  indices.forEach((frame,i) => {
    function sample(x,y,expected) {
      const offset = i*stride + (y*width+x)*3;
      const rgb = [...pixels.subarray(offset,offset+3)];
      assert(rgb.every((v,k) => Math.abs(v-expected[k]) <= 24),
        path.basename(file)+' frame '+(frame+1)+' x='+x+' RGB '+rgb+' expected '+expected);
    }
    sample(width/2-16,height/2,frame%2 ? [0,0,255] : [255,0,0]);
    sample(width/2+16,height/2,frame%2 ? [0,128,127] : [127,128,0]);
    sample(10,10,[255,255,255]);
  });
  return info.codec_name;
}

const watchdog = setTimeout(() => {console.error('QA timeout'); app.exit(1)}, 90000);
for (const flag of ['enable-gpu-rasterization','enable-accelerated-2d-canvas','disable-renderer-backgrounding'])
  app.commandLine.appendSwitch(flag);
app.whenReady().then(async () => {
  const code = require('esbuild').buildSync({
    entryPoints:[path.resolve(__dirname,'../src/utils/exporter.ts')],
    bundle:true, write:false, format:'iife', globalName:'qa'
  }).outputFiles[0].text;
  const win = new BrowserWindow({show:false,webPreferences:{backgroundThrottling:false}});
  await win.loadFile(__filename);
  const files = await win.webContents.executeJavaScript(code+'\n('+render+')('+[width,height,count,fps]+')');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(),'celsketch-files-'));
  try {
    for (const [name,data] of Object.entries(files)) {
      assert.match(name,/^stamp(?:_\d{4}\.png|\.(gif|mp4|webm))$/);
      fs.writeFileSync(path.join(dir,name),Buffer.from(data,'base64'));
    }
    const indices = Array.from({length:count},(_,i)=>i);
    const videos = Object.keys(files).filter(n=>/\.(mp4|webm)$/.test(n));
    assert(videos.length,'Missing video');
    assert.equal(Object.keys(files).length,count+1+videos.length);
    const errors = [];
    for (const name of [...indices.map(i=>'stamp_'+String(i+1).padStart(4,'0')+'.png'),'stamp.gif',...videos]) {
      try {
        assert(files[name],name+' empty (0 bytes) or missing');
        const frames = name.endsWith('.png') ? [Number(name.slice(6,10))-1] : indices;
        const codec = verify(path.join(dir,name),frames);
        console.log('PASS', name, codec, frames.length, 'decoded, stamp and overlay verified');
      } catch(e) { errors.push(e); console.error(name,e.message); }
    }
    assert.equal(errors.length,0,'Failed exports');
  } finally {
    for (const name of fs.readdirSync(dir)) fs.unlinkSync(path.join(dir,name));
    fs.rmdirSync(dir);
  }
  clearTimeout(watchdog);
  app.exit(0);
}).catch(e=>{console.error(e); app.exit(1)});
