import { extname } from 'node:path';

export function saveFormat(filePath: string, imageOnly: boolean) {
  switch (extname(filePath).toLowerCase()) {
    case '.celsketch': if (!imageOnly) return 'project'; break;
    case '.png': return 'png';
    case '.jpg':
    case '.jpeg': return 'jpeg';
  }
  throw Error(imageOnly ? 'Use .png, .jpg ou .jpeg.' : 'Use .celsketch, .png, .jpg ou .jpeg.');
}

export function imageBytes(filePath: string, url: string) {
  const format = saveFormat(filePath, true);
  const prefix = 'data:image/' + format + ';base64,';
  const signature = Buffer.from(format === 'png' ? '89504e470d0a1a0a' : 'ffd8ff', 'hex');
  const bytes = Buffer.from(url.slice(prefix.length), 'base64');
  if (!url.startsWith(prefix) || !bytes.subarray(0, signature.length).equals(signature)) {
    throw Error('Imagem inválida para a extensão escolhida.');
  }
  return bytes;
}
