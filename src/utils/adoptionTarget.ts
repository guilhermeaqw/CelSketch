// Which cache key a sealed live buffer may be adopted under.
//
// The painter reads the effective cel: for a held/stretched exposure that
// is an earlier source frame, so the base bitmap lives under the source
// key. The commit, however, writes strokes at the current frame. When the
// commit materializes the held cel (eraser, holdFrames or alphaLock — the
// same condition addStroke/addStrokesBatch use), the committed strokes are
// exactly base + new stroke(s) under the current frame's key, so the offer
// must carry that target key or adoption can never match. An empty base
// adopts under the target key too: the committed cel is just the new
// stroke either way.
//
// When the commit does not materialize (plain brush on a stretched cel),
// the committed cel contains only the new stroke while the live buffer
// holds base + draft, so adoption must stay impossible: the offer keeps
// the source key, whose stroke count can never validate.
export function adoptionOffer(input: {
  layerId: string;
  currentFrame: number;
  celSourceFrame: number;
  baseKey: string;
  tool: string;
  holdFrames?: boolean;
  alphaLock?: boolean;
  baseCount: number;
}): { key: string; adoptableTarget: boolean } {
  const materializes = input.tool === 'eraser' || !!input.holdFrames || !!input.alphaLock;
  const adoptableTarget =
    input.celSourceFrame === input.currentFrame || materializes || input.baseCount === 0;
  return {
    key: adoptableTarget ? `${input.layerId}:${input.currentFrame}:base` : input.baseKey,
    adoptableTarget
  };
}
