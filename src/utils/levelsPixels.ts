export function mapLevels(data: Uint8ClampedArray, composed: Uint8Array) {
  const len = data.length;
  for (let i = 0; i < len; i += 4) {
    if (data[i + 3] === 0) continue;
    data[i] = composed[data[i]];
    data[i + 1] = composed[data[i + 1]];
    data[i + 2] = composed[data[i + 2]];
  }
}
