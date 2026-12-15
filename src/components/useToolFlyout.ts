import React, { useRef } from 'react';
import { useMenuBounds } from './useMenuBounds';

export function useToolFlyout(
  flyoutPos: { left: number; top: number } | null,
  onOpen: (rect: DOMRect) => void,
  onClose: () => void
) {
  const isOpen = !!flyoutPos;
  const flyoutRef = useMenuBounds(flyoutPos?.left, flyoutPos?.top);
  const triggerRef = useRef<HTMLDivElement>(null);
  const focusOnOpen = useRef(false);
  React.useLayoutEffect(() => {
    if (isOpen && focusOnOpen.current) {
      focusOnOpen.current = false;
      flyoutRef.current?.querySelector<HTMLButtonElement>('button[data-current]')?.focus();
    }
  }, [isOpen, flyoutRef]);

  const triggerOpen = () => {
    const rect = triggerRef.current?.getBoundingClientRect();
    if (rect) onOpen(rect);
  };

  const openWithFocus = () => {
    if (isOpen) flyoutRef.current?.querySelector<HTMLButtonElement>('button[data-current]')?.focus();
    else {
      focusOnOpen.current = true;
      triggerOpen();
    }
  };

  const onTriggerKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowDown') return;
    event.preventDefault();
    event.stopPropagation();
    openWithFocus();
  };

  const onFlyoutKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (!['ArrowUp', 'ArrowDown', 'ArrowLeft', 'Tab', 'Escape'].includes(event.key)) return;
    event.stopPropagation();
    if (event.key !== 'Tab') event.preventDefault();
    if (event.key === 'ArrowLeft' || event.key === 'Tab' || event.key === 'Escape') {
      triggerRef.current?.querySelector('button')?.focus();
      onClose();
      return;
    }
    const items = Array.from(event.currentTarget.querySelectorAll('button'));
    const index = items.indexOf(event.target as HTMLButtonElement);
    const step = event.key === 'ArrowDown' ? 1 : -1;
    items[(index + step + items.length) % items.length].focus();
  };

  return { triggerRef, flyoutRef, triggerOpen, openWithFocus, onTriggerKeyDown, onFlyoutKeyDown };
}
