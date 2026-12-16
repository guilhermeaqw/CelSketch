export function frameDeletionTarget(
  focus: 'layers' | 'frames' | null,
  selected: { layerId: string; start: number; end: number } | null,
  hovered: { layerId: string; frame: number } | null
) {
  if (focus === 'frames' && selected) return selected;
  return hovered && { layerId: hovered.layerId, start: hovered.frame, end: hovered.frame };
}

// Keep native keyboard clicks without triggering canvas pan or playback.
export function stopTimelineActivation(event: React.KeyboardEvent<HTMLButtonElement>) {
  if (event.key !== ' ' && event.key !== 'Enter') return;
  if (event.altKey || event.shiftKey || event.ctrlKey || event.metaKey) return;
  event.stopPropagation();
}
