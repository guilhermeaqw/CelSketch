import type { DrawingLayer, HarmonyProjectData } from '../types/harmony';
import { packProjectToZip } from './projectCodec';

type Message = {header: Omit<HarmonyProjectData,'layers'>} | {layers: DrawingLayer[]} | {count:number};
let project: HarmonyProjectData | undefined;

self.onmessage = async (event: MessageEvent<Message>) => {
  const data = event.data;
  if ('header' in data) {
    project = { ...data.header, layers: [] };
  } else if (project && 'layers' in data) {
    project.layers.push(...data.layers);
  } else if (project && 'count' in data && project.layers.length === data.count) {
    try {
      const bytes = await packProjectToZip(project);
      self.postMessage(bytes, { transfer: [bytes.buffer] });
    } catch {
      self.postMessage(null);
    }
  } else {
    self.postMessage(null);
  }
};
self.onmessageerror = () => self.postMessage(null);
