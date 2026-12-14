const {spawnSync}=require('node:child_process');
const fs=require('node:fs'),path=require('node:path');
const sets={normal:[],light:['--eco'],software:['--software-only'],record:['--record'],lightRecord:['--eco','--record'],illustration:['--illustration']};
const plan=process.argv.slice(2);
if(!plan.length)plan.push('normal:4k','normal:hd','record:hd','light:4k','lightRecord:4k','software:hd','software:4k','illustration:hd','illustration:4k','record:4k','normal:4k','record:hd','normal:hd','lightRecord:4k','light:4k','record:4k','normal:4k');
const report=process.env.CEL_BENCH_REPORT||path.join(require('node:os').tmpdir(),'celsketch-'+Date.now()+'.jsonl');
console.log('Report',report);
for(const key of plan){
 const [mode,res]=key.split(':');
 if(!Object.hasOwn(sets,mode)||!['4k','hd'].includes(res))throw Error('Invalid case '+key);
 const args=[path.join(__dirname,'benchmark-strokes.cjs'),'--100',...sets[mode]];
 if(sets[mode].includes('--record'))args.push('--audit');
 if(res==='4k')args.push('--4k');
 const proc=spawnSync(require('electron'),args,{encoding:'utf8',windowsHide:true,timeout:190000});
 if(proc.status!==0){console.error(key,proc.stderr,proc.stdout.slice(-250));process.exitCode=1;continue}
 const result=JSON.parse(proc.stdout.split(/\r?\n/).find(line=>line.startsWith('{"blank"')));
 const row=JSON.stringify({key,...result});
 fs.appendFileSync(report,row+'\n');
 console.log(key,result.p95,result.total);
}
