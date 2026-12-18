export type PointerOwner = Pick<PointerEvent, 'pointerId' | 'pointerType' | 'isTrusted'>;

// Scripted events can reuse an ID that the browser assigned to a physical device.
export function ownsPointer(owner: PointerOwner | null, event: PointerOwner) {
  return owner !== null && owner.pointerId === event.pointerId &&
    owner.pointerType === event.pointerType && owner.isTrusted === event.isTrusted;
}
