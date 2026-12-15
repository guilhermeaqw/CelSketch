// Canvas PNGs have a 33-byte signature + IHDR. A pHYs chunk is 21 bytes.
// Both are multiples of three, so the compressed base64 pixels can stay untouched.
export function withPngDensity(url: string, dpi = 96): string {
  const prefix = 'data:image/png;base64,';
  if (!url.startsWith(prefix) || !Number.isFinite(dpi)) return url;
  const offset = prefix.length + 44;
  const chunk = new Uint8Array(21);
  chunk.set([0, 0, 0, 9, 112, 72, 89, 115]);
  const view = new DataView(chunk.buffer);
  const ppm = Math.round(Math.min(2400, Math.max(1, dpi)) / 0.0254);
  view.setUint32(8, ppm);
  view.setUint32(12, ppm);
  chunk[16] = 1;
  let crc = 0xffffffff;
  for (let i = 4; i < 17; i++) {
    crc ^= chunk[i];
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  }
  view.setUint32(17, crc ^ 0xffffffff);
  const previous = atob(url.slice(offset, offset + 12)).slice(0, 8);
  const skip = previous === '\0\0\0\tpHYs' ? 28 : 0;
  return url.slice(0, offset) + btoa(String.fromCharCode(...chunk)) + url.slice(offset + skip);
}
