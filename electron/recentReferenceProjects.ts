import { Readable } from 'node:stream';
import { randomUUID } from 'node:crypto';
import { lstat, readFile, realpath } from 'node:fs/promises';
import * as path from 'node:path';
import type { WebContents } from 'electron';

import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';

const lists = new WeakMap<WebContents, Map<string, string>>();
const mime = new Map(Object.entries({
  png:'image/png', jpg:'image/jpeg', jpeg:'image/jpeg', webp:'image/webp',
  gif:'image/gif', svg:'image/svg+xml', bmp:'image/bmp', avif:'image/avif',
  mp4:'video/mp4', webm:'video/webm', bin:'application/octet-stream'
}));

async function readBoard(file: string, hydrate: boolean) {
  if (!path.isAbsolute(file) || /^[\\/]{2}/.test(file) || file.slice(2).includes(':') ||
      !/^\.(celsketch|nexo|hrm)$/i.test(path.extname(file)) ||
      !(await lstat(file)).isFile()) return null;
  // Windows may expand a short directory name (e.g. RUNNER~1) in realpath.
  const canonical = await realpath(file);
  if (/^[\\/]{2}/.test(canonical) ||
      path.relative(path.join(await realpath(path.dirname(file)),path.basename(file)),canonical)) return null;

  const bytes = await readFile(canonical);
  const { default: JSZip } = await import('jszip');
  const zip = bytes.readUInt32LE(0) === 0x04034b50 ? await JSZip.loadAsync(bytes) : null;
  const json = zip ? await zip.file('scene.json')?.async('string') : bytes.toString('utf8');
  if (!json) return null;
  const scene = JSON.parse(json);
  const board = scene?.referenceBoard;
  if (!Array.isArray(scene?.layers) || !Array.isArray(board?.items) || !board.items.length) return null;

  const previews:string[]=[];
  // Keep the first reference and sample recent additions before shared older images.
  const candidates = hydrate ? board.items : [board.items[0], ...board.items.slice(1).reverse()];
  const cache = new Map<string, string>();
  for (const item of candidates) {
    if (!item || typeof item.id !== 'string' || typeof item.kind !== 'string') return null;
    if (item.src != null && typeof item.src !== 'string') return null;
    if (!hydrate && previews.length<3 && item.kind==='image' && item.src?.length < 2800000 &&
        /^data:image\/(png|jpeg|webp);base64,/i.test(item.src)) previews.push(item.src);
    if (!item.src || /^data:(image\/|video\/|application\/octet-stream;)/i.test(item.src)) continue;
    const match = /^@asset:(assets\/[\w-]+\.([a-z0-9]+))$/i.exec(item.src);
    const type = match && mime.get(match[2].toLowerCase());
    const entry = match && zip?.file(match[1]);
    if (!entry || !type) return null;
    if (!hydrate) {
      if (previews.length<3 && item.kind==='image' && ['image/png','image/jpeg','image/webp'].includes(type)) {
        const chunks:Buffer[]=[];
        let size=0;
        for await (const chunk of new Readable().wrap(entry.nodeStream())) {
          size+=chunk.length;
          if(size>2*1024*1024) break;
          chunks.push(chunk);
        }
        if(size && size<=2*1024*1024) previews.push('data:'+type+';base64,'+Buffer.concat(chunks).toString('base64'));
      }
      continue;
    }
    let url = cache.get(item.src);
    if (!url) {
      url = 'data:' + type + ';base64,' + await entry.async('base64');
      cache.set(item.src, url);
    }
    item.src = url;
  }
  return { cover:previews[0], extras:previews.slice(1), items: board.items, groups: Array.isArray(board.groups) ? board.groups : [],
    view: board.view, grayscale: board.grayscale };
}

type Entry = { id:string; name:string; count:number;cover?:string;extras?:string[] };
type Job = { files:string[] } | { file:string };
async function run(job:Job) {
  if ('file' in job) return readBoard(job.file,true);
  const matches: { file:string; count:number;cover?:string;extras?:string[] }[] = [];
  for(const file of job.files) {
    const board = await readBoard(file,false).catch(error=>{
      if(error.code==='MODULE_NOT_FOUND')throw error;
      console.warn('Recent reference read failed', error.code ?? error.name);
      return null;
    });
    if (board) matches.push({file,count:board.items.length,cover:board.cover,extras:board.extras});
    if (matches.length===3) break;
  }
  return matches;
}

// Decompression and JSON parsing must not stall Electron's window events.
if (!isMainThread && workerData?.recentBoards) {
  run(workerData.recentBoards).then(result=>parentPort?.postMessage(result))
    .catch(()=>parentPort?.postMessage(null));
}

function offload<T>(job:Job) {
  return new Promise<T|null>((resolve,reject)=>{
    const worker = new Worker(__filename,{workerData:{recentBoards:job}});
    worker.once('message',resolve);
    worker.once('error',reject);
    worker.once('exit',()=>resolve(null));
  });
}

export async function listRecentProjects(owner: WebContents, current?:string | null, after?:unknown) {
  const files = after===undefined ? new Map<string,string>() : lists.get(owner);
  if(!files || (after!==undefined && (typeof after!=='string'||!files.has(after))))return [];
  const previous=typeof after==='string'?files.get(after):undefined;
  lists.set(owner, files);
  const result: Entry[] = [];
  // Read the same history as the welcome screen without accepting paths over IPC.
  const raw = await owner.executeJavaScriptInIsolatedWorld(1001, [
    { code: `(()=>{
      let recent=[],library={};
      try{recent=JSON.parse(localStorage.getItem('celsketch_recent_projects')||'[]')}catch{}
      try{library=JSON.parse(localStorage.getItem('celsketch_library_v1')||'{}')}catch{}
      return JSON.stringify([...(Array.isArray(recent)?recent:[]),...Object.keys(library?.projects||{})]);
    })()` }
  ]).catch(() => null);
  if (typeof raw !== 'string') return result;
  let history: unknown;
  try { history = JSON.parse(raw); } catch { return result; }
  if (!Array.isArray(history)) return result;
  const all = [...new Set(history.filter((v):v is string=>typeof v==='string' &&
    !!v && (!current || !!path.relative(current,v))))];
  const candidates=previous?all.slice(all.indexOf(previous)+1):all;
  if (!candidates.length || lists.get(owner)!==files) return result;
  const matches = await offload<{file:string;count:number;cover?:string;extras?:string[]}[]>({files:candidates});
  if (lists.get(owner)!==files) return result;
  if (!matches) throw Error('Reference library unavailable');
  for (const {file,count,cover,extras} of matches) {
    const id = [...files].find(pair=>pair[1]===file)?.[0]??randomUUID();
    files.set(id,file);
    result.push({id,name:path.parse(file).name,count,cover,extras});
  }
  return result;
}

export async function loadRecentProject(owner: WebContents, id: unknown) {
  const file = typeof id === 'string' && lists.get(owner)?.get(id);
  return file ? offload({file}).catch(() => null) : null;
}
