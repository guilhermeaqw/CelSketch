import { extname } from 'node:path';

export function saveFormat(filePath: string) {
  switch (extname(filePath).toLowerCase()) {
    case '.celsketch': return 'project';
    case '.png': return 'png';
    case '.jpg':
    case '.jpeg': return 'jpeg';
    case '.psd': return 'psd';
  }
  throw Error('Use .celsketch, .png, .jpg, .jpeg ou .psd.');
}

export function imageBytes(filePath: string, url: string) {
  const format = saveFormat(filePath);
  if (format !== 'png' && format !== 'jpeg') {
    throw Error('Imagem inválida para a extensão escolhida.');
  }
  const prefix = 'data:image/' + format + ';base64,';
  const signature = Buffer.from(format === 'png' ? '89504e470d0a1a0a' : 'ffd8ff', 'hex');
  const bytes = Buffer.from(url.slice(prefix.length), 'base64');
  if (!url.startsWith(prefix) || !bytes.subarray(0, signature.length).equals(signature)) {
    throw Error('Imagem inválida para a extensão escolhida.');
  }
  return bytes;
}

export function psdBytes(filePath: string, bytes: Uint8Array) {
  // '8BPS' is the Photoshop file signature; anything else in a .psd is a bug
  // in the encoder, not a file worth writing over the user's pick.
  if (saveFormat(filePath) !== 'psd' || bytes.length < 4 ||
      Buffer.from(bytes.buffer, bytes.byteOffset, 4).toString('ascii') !== '8BPS') {
    throw Error('PSD inválido para a extensão escolhida.');
  }
  return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}
