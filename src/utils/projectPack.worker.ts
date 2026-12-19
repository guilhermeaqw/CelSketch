import type { DrawingLayer, HarmonyProjectData } from '../types/harmony';
import { packProjectToZip } from './projectCodec';

type Header = Omit<HarmonyProjectData, 'layers'>;
type Entry = { reuse: number } | { layer: DrawingLayer };
type Message =
  | { id: number; header: Partial<Header>; headerKeys: string[] }
  | { id: number; entries: Entry[] }
  | { id: number; count: number };

// The last successfully packed revision. The sender references unchanged
// layers/header fields by identity instead of cloning them again; retained
// state only advances after a pack succeeds, so a failed job never desyncs
// the two sides. packProjectToZip does not mutate its input.
let retained: { header: Header; layers: DrawingLayer[] } | undefined;
let job: { id: number; header: Header; layers: DrawingLayer[] } | undefined;

self.onmessage = async (event: MessageEvent<Message>) => {
  const data = event.data;
  const fail = () => {
    job = undefined;
    self.postMessage({ id: data?.id, bytes: null });
  };
  try {
    if ('header' in data) {
      const header: Record<string, unknown> = {};
      for (const key of data.headerKeys) {
        header[key] = key in data.header
          ? (data.header as Record<string, unknown>)[key]
          : (retained?.header as Record<string, unknown> | undefined)?.[key];
      }
      job = { id: data.id, header: header as Header, layers: [] };
    } else if (job && data.id === job.id && 'entries' in data) {
      for (const entry of data.entries) {
        if ('reuse' in entry) {
          const layer = retained?.layers[entry.reuse];
          if (!layer) return fail();
          job.layers.push(layer);
        } else {
          job.layers.push(entry.layer);
        }
      }
    } else if (job && data.id === job.id && 'count' in data && job.layers.length === data.count) {
      const { header, layers } = job;
      const bytes = await packProjectToZip({ ...header, layers });
      retained = { header, layers };
      job = undefined;
      self.postMessage({ id: data.id, bytes }, { transfer: [bytes.buffer] });
    } else {
      fail();
    }
  } catch {
    fail();
  }
};
self.onmessageerror = () => {
  job = undefined;
  self.postMessage({ id: -1, bytes: null });
};
