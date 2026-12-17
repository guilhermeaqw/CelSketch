type Reference = { src: string; x: number; y: number; width: number; height: number }
type Matrix = number[]
const MiB = 1024 * 1024
const limit = 4096

function check(ok: unknown, reason: string): asserts ok {
  if (!ok) throw new Error('PureRef: ' + reason)
}

// In 2.1 the preview replaces the first N bytes of SQLite, saved at EOF.
function database(buffer: ArrayBuffer) {
  const bytes = new Uint8Array(buffer)
  check(bytes.length <= 128 * MiB, 'arquivo excede 128 MiB')
  const view = new DataView(buffer)
  check(bytes.length >= 36 && view.getUint32(0) === 6 &&
    view.getUint32(4) === 0x0032002e && view.getUint16(8) === 49,
    'arquivo inválido ou versão incompatível (esperado .pur 2.1)')
  const offset = Number(view.getBigUint64(14))
  const n = bytes.length - offset
  check(n >= 100 && n <= offset &&
    new TextEncoder().encode('SQLite format 3\0').every((v,i) => bytes[offset+i] === v),
    'banco ausente ou truncado')
  const page = view.getUint16(offset+16)
  check(page >= 512 && page * view.getUint32(offset+28) === offset,
    'tamanho do banco inválido')
  const db = bytes.slice(0,offset)
  db.set(bytes.subarray(offset))
  return db
}

// Qt QVariant(QTransform) serialized as Latin-1 characters stored in UTF-8.
function matrix(value: unknown): Matrix {
  check(value instanceof Uint8Array && value.length <= 154, 'transformação inválida')
  const chars = new TextDecoder().decode(value)
  check(chars.length === 77 && !/[^\x00-\xff]/.test(chars), 'transformação corrompida')
  const view = new DataView(Uint8Array.from(chars, c => c.charCodeAt(0)).buffer)
  const m = Array.from({length:9}, (_,i) => view.getFloat64(5+i*8))
  check(view.getUint32(0) === 80 && m.every(Number.isFinite) &&
    m[2] === 0 && m[5] === 0 && m[8] === 1, 'transformação não suportada')
  return [m[0],m[1],m[3],m[4],m[6],m[7]]
}

function compose([a,b,c,d,x,y]: Matrix, [e,f,g,h,u,v]: Matrix) {
  return [a*e+c*f,b*e+d*f,a*g+c*h,b*g+d*h,a*u+c*v+x,b*u+d*v+y]
}

function source(data: unknown) {
  check(data instanceof Uint8Array && data.length >= 12, 'imagem ausente ou truncada')
  const head = String.fromCharCode(...data.subarray(0,12))
  const mime = head.startsWith('\xff\xd8\xff') ? 'jpeg'
    : head.startsWith('\x89PNG\r\n\x1a\n') ? 'png'
    : head.startsWith('RIFF') && head.endsWith('WEBP') ? 'webp'
    : /^GIF8[79]a/.test(head) ? 'gif' : ''
  check(mime, 'formato de imagem não suportado')
  const chunks = []
  for (let i=0; i<data.length; i+=24576)
    chunks.push(btoa(String.fromCharCode(...data.subarray(i,i+24576))))
  return 'data:image/' + mime + ';base64,' + chunks.join('')
}

export async function readPureRef(buffer: ArrayBuffer): Promise<Reference[]> {
  const bytes = database(buffer)
  const {default:init} = await import('sql.js/dist/sql-wasm-inline.js')
  const SQL = await init()
  const db = new SQL.Database(bytes)
  try {
    db.exec('PRAGMA trusted_schema=OFF; PRAGMA query_only=ON')
    const rows = (sql: string) => db.exec(sql)[0]?.values ?? []
    check(rows(`SELECT name FROM sqlite_master WHERE type='table'
      AND name IN ('items','images','items_images') AND rootpage>0`).length === 3,
      'estrutura de tabelas incompatível')
    const nodes = new Map<unknown,{parent:unknown; transform:Matrix}>()
    for (const [id,parent,t] of rows(`SELECT id,parent,substr(CAST(transform AS BLOB),1,155)
      FROM items LIMIT ${limit+1}`)) {
      check(nodes.size < limit, 'mais de 4096 itens')
      nodes.set(id,{parent,transform:matrix(t)})
    }
    const sources = new Map<number,string>()
    const result: Reference[] = []
    let total = 0, pixels = 0
    const images = rows(`SELECT i.id,i.image,substr(CAST(i.image_transform AS BLOB),1,155),
      p.width,p.height,length(p.data) FROM items_images i
      LEFT JOIN images p ON p.id=i.image ORDER BY i.id LIMIT ${limit+1}`)
    check(images.length <= limit, 'mais de 4096 imagens')
    for (const [id,key,t,w,h,size] of images) {
      check(typeof key === 'number' && Number.isSafeInteger(key) &&
        typeof size === 'number' && size > 0, 'imagem vinculada ou ausente')
      check(typeof w === 'number' && typeof h === 'number' && w>0 && h>0 &&
        w*h <= 64e6 && (pixels += w*h) <= 256e6, 'dimensões ou total de pixels excedido')
      let transform = matrix(t), current = id
      for (let depth=0; current !== -1; depth++) {
        const node = nodes.get(current)
        check(node && depth < 64, 'grupo ausente, cíclico ou profundo demais')
        transform = compose(node.transform,transform)
        current = node.parent
      }
      const [a,b,c,d,u,v] = transform
      const width = Math.abs(a*w)+Math.abs(c*h), height = Math.abs(b*w)+Math.abs(d*h)
      const x = u+Math.min(0,a*w)+Math.min(0,c*h)
      const y = v+Math.min(0,b*w)+Math.min(0,d*h)
      check(width>0 && height>0 && [x,y,width,height].every(n => Math.abs(n)<1e9),
        'geometria inválida')
      let src = sources.get(key)
      if (!src) {
        check(size <= 32*MiB && (total += size) <= 96*MiB, 'limite de bytes de imagens excedido')
        src = source(rows('SELECT data FROM images WHERE id='+key+' LIMIT 1')[0]?.[0])
        sources.set(key,src)
      }
      result.push({src,x,y,width,height})
    }
    check(result.length, 'nenhuma imagem incorporada')
    return result
  } catch (error) {
    if (error instanceof Error && error.message.startsWith('PureRef:')) throw error
    throw new Error('PureRef: banco corrompido ou incompatível')
  } finally {
    db.close()
  }
}
