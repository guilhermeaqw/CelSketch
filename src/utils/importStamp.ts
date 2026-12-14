const MAX_FRAMES = 240;
const MAX_PIXELS = 16 * 1024 * 1024;
const MAX_CHARS = 32 * 1024 * 1024;
const FPS = 12;

function checkSize(width: number, height: number) {
  if (!(width > 0 && height > 0 && width * height <= MAX_PIXELS &&
        Math.max(width, height) <= 8192)) {
    throw new Error('Dimensões inválidas ou acima de 16 MP ou 8192 px por lado.');
  }
}

function waitForVideo(video: HTMLVideoElement, event: 'loadedmetadata' | 'seeked', start: () => void) {
  return new Promise<void>((resolve, reject) => {
    const finish = (error?: unknown) => {
      clearTimeout(timer);
      video.removeEventListener(event, ready);
      video.removeEventListener('error', failed);
      if (error) reject(error);
      else resolve();
    };
    const ready = () => finish();
    const failed = () => finish(new Error('Não foi possível decodificar o MP4. Verifique o arquivo e o codec.'));
    const timer = setTimeout(failed, 12000);
    video.addEventListener(event, ready);
    video.addEventListener('error', failed);
    try { start(); } catch (error) { finish(error); }
  });
}

type Capture = (source: CanvasImageSource, w: number, h: number, ms: number, count: number) => Promise<void>;

async function readVideo(file: File, capture: Capture) {
  const video = document.createElement('video');
  video.muted = true;
  video.preload = 'auto';
  const url = URL.createObjectURL(file);
  try {
    await waitForVideo(video, 'loadedmetadata', () => { video.src = url; });
    const { videoWidth: w, videoHeight: h, duration } = video;
    checkSize(w, h);
    if (!(duration > 0 && duration <= MAX_FRAMES / FPS)) {
      throw new Error('O MP4 precisa ter duração válida de até 20 segundos.');
    }
    const total = Math.max(1, Math.round(duration * 1000));
    const count = Math.ceil(total * FPS / 1000);
    // Round boundaries instead of accumulating fractional milliseconds.
    const boundary = (i: number) => Math.round(i * total / count);
    for (let i = 0; i < count; i++) {
      await waitForVideo(video, 'seeked', () => { video.currentTime = i * duration / count; });
      if (video.readyState < 2) throw new Error('Quadro de vídeo indisponível.');
      await capture(video, w, h, boundary(i + 1) - boundary(i), count);
    }
  } finally {
    video.removeAttribute('src');
    video.load();
    URL.revokeObjectURL(url);
  }
}

async function readGif(file: File, capture: Capture) {
  if (typeof ImageDecoder === 'undefined') throw new Error('Decodificação de GIF indisponível.');
  const data = await file.arrayBuffer();
  const header = new DataView(data);
  if (data.byteLength < 13 || header.getUint32(0) !== 0x47494638) throw new Error('GIF inválido.');
  checkSize(header.getUint16(6, true), header.getUint16(8, true));
  const decoder = new ImageDecoder({ data, type: 'image/gif', preferAnimation: true, transfer: [data] });
  try {
    await Promise.all([decoder.tracks.ready, decoder.completed]);
    const count = decoder.tracks.selectedTrack?.frameCount ?? 0;
    if (!count || count > MAX_FRAMES) throw new Error('O GIF deve conter de 1 a 240 quadros.');
    for (let i = 0; i < count; i++) {
      const { image } = await decoder.decode({ frameIndex: i });
      try {
        const ms = image.duration ? Math.max(1, Math.round(image.duration / 1000)) : 100;
        await capture(image, image.displayWidth, image.displayHeight, ms, count);
      } finally {
        image.close();
      }
    }
  } finally {
    decoder.close();
  }
}

async function readStill(file: File, count: number, capture: Capture) {
  const image = new Image();
  const url = URL.createObjectURL(file);
  try {
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error(`Imagem inválida: ${file.name}`));
      image.src = url;
    });
    await capture(image, image.naturalWidth, image.naturalHeight, 100, count);
  } finally {
    image.onload = image.onerror = null;
    image.removeAttribute('src');
    URL.revokeObjectURL(url);
  }
}

export async function importStamp(files: File[]): Promise<{ frames: string[]; durations: number[] }> {
  if (!files.length || files.length > MAX_FRAMES) throw new Error('Selecione de 1 a 240 arquivos.');
  const order = new Intl.Collator('pt-BR', { numeric: true });
  const sorted = [...files].sort((a, b) => order.compare(a.name, b.name));
  let bytes = 0;
  const kinds = sorted.map(file => {
    const video = file.type === 'video/mp4' || /\.mp4$/i.test(file.name);
    const gif = file.type === 'image/gif' || /\.gif$/i.test(file.name);
    if (!video && !gif && !/\.(png|jpe?g|webp|bmp|avif)$/i.test(file.name) &&
        !/^image\/(png|jpeg|webp|bmp|avif)$/.test(file.type)) {
      throw new Error(`Formato não suportado: ${file.name}`);
    }
    bytes += file.size;
    if (!file.size || bytes > 128 * 1024 ** 2 || (!video && file.size > 32 * 1024 ** 2)) {
      throw new Error('Arquivo vazio ou limite excedido (32 MiB por imagem, 128 MiB no total).');
    }
    return video ? 'video' : gif ? 'gif' : 'still';
  });
  if (sorted.length > 1 && kinds.some(kind => kind !== 'still')) {
    throw new Error('Importe um GIF, um MP4 ou uma sequência de imagens estáticas.');
  }

  const frames: string[] = [];
  const durations: number[] = [];
  let chars = 0;
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas indisponível.');
  const capture: Capture = async (source, w, h, ms, count) => {
    checkSize(w, h);
    // Budget for decoded frames as well as the encoded strings retained by the caller.
    const scale = Math.min(1, 1024 / Math.max(w, h), Math.sqrt(MAX_PIXELS / (count * w * h)));
    const width = Math.max(1, Math.floor(w * scale));
    const height = Math.max(1, Math.floor(h * scale));
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    ctx.clearRect(0, 0, width, height);
    ctx.drawImage(source, 0, 0, width, height);
    const blob = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(value => value ? resolve(value) : reject(new Error('Falha ao gerar PNG.')), 'image/png'));
    chars += 22 + 4 * Math.ceil(blob.size / 3);
    if (chars > MAX_CHARS) throw new Error('Carimbo muito grande. Reduza a resolução ou o número de quadros.');
    const url = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    });
    frames.push(url);
    durations.push(ms);
  };
  try {
    if (kinds[0] === 'video') await readVideo(sorted[0], capture);
    else if (kinds[0] === 'gif') await readGif(sorted[0], capture);
    else for (const file of sorted) await readStill(file, sorted.length, capture);
    return { frames, durations };
  } finally {
    canvas.width = canvas.height = 0;
  }
}
