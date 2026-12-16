import { useEffect } from 'react';

export function useFilterShortcuts(
  open: boolean,
  handleClose: () => void,
  handleApply: () => void,
  allowEnter?: (event: KeyboardEvent) => boolean
) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        handleClose();
      } else if (e.key === 'Enter' && (!allowEnter || allowEnter(e))) {
        e.preventDefault();
        e.stopPropagation();
        handleApply();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [open, handleClose, handleApply, allowEnter]);
}
