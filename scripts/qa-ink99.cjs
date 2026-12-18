const path = require('node:path')
const root = path.resolve(__dirname, '..')
if (!process.versions.electron) {
  const env = { ...process.env }
  delete env.ELECTRON_RUN_AS_NODE
  const result = require('node:child_process').spawnSync(require('electron'), [__filename], {
    env, cwd: root, stdio: 'inherit', timeout: 90000
  })
  if (result.error) throw result.error
  process.exit(result.status ?? 1)
}
const { app, BrowserWindow } = require('electron')
app.setPath('userData',require('fs').mkdtempSync(path.join(require('os').tmpdir(),'ink99-')))
app.commandLine.appendSwitch('disable-http-cache')
app.whenReady().then(async () => {
  const ts = require('typescript')
  const file = path.join(root, 'src/utils/variableRibbon.ts')
  const source = ts.createSourceFile(file, require('fs').readFileSync(file,'utf8'),ts.ScriptTarget.Latest)
  const fn = source.statements.find(s => ts.isFunctionDeclaration(s) && s.name?.text === 'renderVariableWidthRibbon')
  console.log('Electron', process.versions.electron, 'parameters', fn.parameters.map(p=>p.getText(source)).join(', '))
  if (fn.parameters.length < 6) console.warn('Baseline only: sixth argument absent')
  const previous = require('node:child_process').execFileSync('git',
    ['show','a2e8a28:src/utils/variableRibbon.ts'], { cwd:root, encoding:'utf8' })
  const legacy = require('esbuild').transformSync(previous, {
    loader:'ts',format:'iife',globalName:'legacy'
  }).code
  const code = require('esbuild').buildSync({
    stdin: { resolveDir: root, contents: `
      import { kuroPreview } from './src/utils/kuroPreview'
      import { ribbonInk, sizePressure } from './src/utils/pressureInk'
      import { renderVariableWidthRibbon } from './src/utils/variableRibbon'
      import { linear } from './src/utils/responseCurve'
      window.run = () => (${benchmark.toString()})(kuroPreview,ribbonInk,sizePressure,renderVariableWidthRibbon,linear)
    ` }, bundle:true, write:false, format:'iife'
  }).outputFiles[0].text
  const win = new BrowserWindow({show:false, webPreferences:{backgroundThrottling:false,partition:'ink99'}})
  await win.loadURL('data:text/html,<canvas width="1600" height="900"></canvas>')
  console.log(await win.webContents.executeJavaScript(legacy + '\n' + code + '\nwindow.run()'))
  app.exit(0)
}).catch(e=>{console.error(e);app.exit(1)})

function benchmark(kuroPreview,ribbonInk,sizePressure,renderVariableWidthRibbon,linear) {
  const ctx = document.querySelector('canvas').getContext('2d')
  const now = () => performance.now()
  const rows = ['Only the outline changes between modes. Timings exclude presentation.', 'raw curvePts incremental frames | ms p50/p95: curve ink render total']
  for (const n of [1024,4096]) {
    const points = Array.from({length:n}, (_,i)=>({
      x:800+720*Math.sin(i*.006), y:450+380*Math.sin(i*.013),
      pressure:.55+.43*Math.sin(i*.047), elapsedMs:i*4
    }))
    const data = [[],[]]
    let count
    for (const mode of [false,true,true,false]) {
      const stroke = {points:points.slice(0,n-24),size:16,minSize:.1,pressureMapping:{size:linear,opacity:linear}}
      for(let i=n-24;i<n;i++){
        stroke.points.push(points[i])
        ctx.clearRect(0,0,1600,900)
        ctx.fillStyle='#222'
        ctx.globalAlpha=1
        const a=now()
        const preview=kuroPreview(stroke,35)
        const pts=preview.points
        const b=now()
        ribbonInk(ctx,pts,16,'#222',stroke.pressureMapping,true)
        const c=now()
        const radius=preview.cacheRadius((p,j)=>8*(.1+.9*Math.pow(sizePressure(stroke,p,pts[j]),1.25)))
        if(mode)renderVariableWidthRibbon(ctx,pts,radius,undefined,true,true)
        else legacy.renderVariableWidthRibbon(ctx,pts,radius,undefined,true)
        const d=now()
        if(i>=n-20)data[+mode].push([b-a,c-b,d-c,d-a])
        count=pts.length
      }
    }
    data.forEach((samples,m)=>{
      const stats=samples[0].map((_,j)=>{
        const sorted=samples.map(s=>s[j]).sort((a,b)=>a-b)
        return [.5,.95].map(q=>sorted[Math.ceil(q*sorted.length)-1].toFixed(3)).join('/')
      })
      rows.push([n,count,Boolean(m),samples.length,...stats].join(' '))
    })
  }
  return rows.join('\n')
}
