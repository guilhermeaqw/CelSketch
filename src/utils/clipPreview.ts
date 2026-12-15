type Preview = { bytes: Uint8Array; mime: 'image/jpeg' | 'image/png'; area: number };
const maxImage = 64 * 1024 * 1024;
const sqliteHeader = new TextEncoder().encode('SQLite format 3\0');

function jpeg(bytes: Uint8Array, start: number, view: DataView): Preview | undefined {
  // Skip length-prefixed segments (EXIF can itself contain a JPEG) and handle
  // stuffed bytes, restart markers and multiple progressive scans.
  let p = start + 2, area = 0, scan = false;
  const end = Math.min(bytes.length, start + maxImage);
  while (p < end) {
    if (scan) p = bytes.indexOf(255, p);
    if (p < 0 || p >= end || bytes[p++] !== 255) return;
    while (bytes[p] === 255) p++;
    const marker = bytes[p++];
    if (marker === 0xd9) {
      if (area && scan) return {bytes:bytes.subarray(start,p),mime:'image/jpeg',area};
      return;
    }
    if (scan && (marker === 0 || (marker >= 0xd0 && marker <= 0xd7))) continue;
    if (marker === 0xd8 || marker === 0 || p+2 > end) return;
    const size = view.getUint16(p);
    if (size < 2 || p+size > end) return;
    if (marker >= 0xc0 && marker <= 0xc3 && size >= 8) {
      area = view.getUint16(p+3) * view.getUint16(p+5);
    }
    scan = marker === 0xda;
    p += size;
  }
}

function png(bytes: Uint8Array, start: number, view: DataView): Preview | undefined {
  if (start+33 > bytes.length || view.getUint32(start) !== 0x89504e47 ||
      view.getUint32(start+4) !== 0x0d0a1a0a || view.getUint32(start+8) !== 13 ||
      view.getUint32(start+12) !== 0x49484452) return;
  const area = view.getUint32(start+16) * view.getUint32(start+20);
  let data = false;
  const end = Math.min(bytes.length,start+maxImage);
  for (let p=start+33; p+12<=end;) {
    const size = view.getUint32(p), type = view.getUint32(p+4);
    p += 12 + size;
    if (type === 0x49444154) data = true;
    if (type === 0x49454e44) {
      if (size === 0 && data) return {bytes:bytes.subarray(start,p),mime:'image/png',area};
      return;
    }
  }
}

function embedded(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  const found: Preview[] = [];
  for (let i=0; i+3<bytes.length; i++) {
    const image = bytes[i] === 137 ? png(bytes,i,view) :
      bytes[i] === 255 && bytes[i+1] === 216 && bytes[i+2] === 255 ? jpeg(bytes,i,view) : undefined;
    if (!image || !image.area || image.area > 100_000_000) continue;
    found.push(image);
    i += image.bytes.length-1;
  }
  return found.sort((a,b)=>b.area-a.area || b.bytes.length-a.bytes.length).slice(0,12);
}

const quote = (name:string) => '"' + name.replace(/"/g,'""') + '"';

async function* databaseImages(bytes: Uint8Array) {
  // Inline WASM avoids a separate file:// fetch in the packaged Electron app.
  const {default:init} = await import('sql.js/dist/sql-wasm-inline.js');
  const SQL = await init();
  const db = new SQL.Database(bytes);
  try {
    db.exec('PRAGMA query_only=ON; PRAGMA trusted_schema=OFF');
    const tables = db.exec(`SELECT name FROM sqlite_master WHERE type='table'
      AND (lower(name) LIKE '%preview%' OR lower(name) LIKE '%thumb%' OR lower(name)='canvas')
      ORDER BY CASE lower(name) WHEN 'canvaspreview' THEN 0 WHEN 'preview' THEN 1 ELSE 2 END LIMIT 24`)[0];
    for (const [name] of tables?.values ?? []) {
      const table = quote(String(name));
      const columns = db.exec('PRAGMA table_info('+table+')')[0];
      for (const [,column,type] of columns?.values ?? []) {
        if (!/blob/i.test(String(type)) && !/image|data|preview|thumb/i.test(String(column))) continue;
        const field = quote(String(column));
        const stmt = db.prepare(`SELECT ${field} FROM ${table} WHERE typeof(${field})='blob'
          AND length(${field}) BETWEEN 16 AND ${maxImage} ORDER BY length(${field}) DESC LIMIT 8`);
        try {
          while (stmt.step()) {
            const blob = stmt.get()[0];
            if (blob instanceof Uint8Array) yield* embedded(blob);
          }
        } finally { stmt.free(); }
      }
    }
  } finally { db.close(); }
}

export async function* clipPreviews(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  let attempts = 0;
  for (let i=bytes.indexOf(83); i>=0 && i+100<=bytes.length; i=bytes.indexOf(83,i+1)) {
    if (!sqliteHeader.every((b,j)=>bytes[i+j]===b)) continue;
    const page = view.getUint16(i+16);
    const pageSize = page === 1 ? 65536 : page;
    const size = pageSize * view.getUint32(i+28);
    if (pageSize < 512 || (pageSize & (pageSize-1)) || !size ||
        size > 256*1024*1024 || size > bytes.length-i) continue;
    if (++attempts > 4) break;
    try {
      yield* databaseImages(bytes.subarray(i,i+size));
    } catch {
      // Damaged database or unavailable WASM: still try standalone previews.
    }
    i += size-1;
  }
  yield* embedded(bytes);
}
