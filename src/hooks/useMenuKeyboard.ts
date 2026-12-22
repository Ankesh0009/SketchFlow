import { useEffect, useRef, type RefObject } from 'react';

function menuItems(container: HTMLElement): HTMLElement[] {
  return Array.from(
    container.querySelectorAll<HTMLElement>(
      '[role="menuitem"]:not([disabled]), [role="menuitemcheckbox"]:not([disabled]), [role="switch"]:not([disabled]), input[type="checkbox"]:not([disabled])',
    ),
  ).filter((el) => el.getClientRects().length > 0);
}

/** Arrow-key navigation for menus and popovers, with Escape restore. */
export function useMenuKeyboard(
  open: boolean,
  menuRef: RefObject<HTMLElement | null>,
  onClose: () => void,
  triggerRef?: RefObject<HTMLElement | null>,
): void {
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!open) return;

    const menu = menuRef.current;
    const firstItem = menu ? menuItems(menu)[0] : null;
    firstItem?.focus();

    const onKey = (event: KeyboardEvent) => {
      const container = menuRef.current;
      if (!container) return;
      const items = menuItems(container);
      const index = items.indexOf(document.activeElement as HTMLElement);

      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopImmediatePropagation();
        onCloseRef.current();
        triggerRef?.current?.focus();
        return;
      }

      if (items.length === 0) return;

      if (event.key === 'ArrowDown') {
        event.preventDefault();
        items[(index + 1 + items.length) % items.length]?.focus();
      } else if (event.key === 'ArrowUp') {
        event.preventDefault();
        items[(index - 1 + items.length) % items.length]?.focus();
      } else if (event.key === 'Home') {
        event.preventDefault();
        items[0]?.focus();
      } else if (event.key === 'End') {
        event.preventDefault();
        items[items.length - 1]?.focus();
      }
    };

    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [open, menuRef, triggerRef]);
}
