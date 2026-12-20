// Buffer view over IPC-received bytes without copying the payload: exports
// and project saves are proportional to the file, so a second full copy in
// the main process only costs time and peak memory. The writers only read
// this view. Shared memory can still change while the write is queued, so
// it is copied; legacy text payloads pass through unchanged.
export function toWritableBuffer(content: string | Uint8Array): string | Buffer {
  if (typeof content === 'string') return content;
  if (content instanceof Uint8Array && content.buffer instanceof ArrayBuffer) {
    return Buffer.from(content.buffer, content.byteOffset, content.byteLength);
  }
  return Buffer.from(content);
}
