import {
  useEffect,
  useImperativeHandle,
  useRef,
  type ForwardedRef,
} from 'react';

type Edges = Pick<DOMRect, 'left' | 'right'>;

// Use physical offsets in both directions. scrollIntoView would also move the
// page (notably when returning to an active tab from an open dialog).
export function tabScrollDelta(list: Edges, tab: Edges, rtl: boolean) {
  const start = tab.left - list.left - 4;
  const end = tab.right - list.right + 4;
  if (start < 0 && end > 0) return rtl ? end : start;
  if (start < 0) return start;
  if (end > 0) return end;
  return 0;
}

export function useVisibleTab<T extends HTMLElement = HTMLDivElement>(
  forwardedRef: ForwardedRef<T> = null,
) {
  const ref = useRef<T>(null);
  useImperativeHandle(forwardedRef, () => ref.current!, []);
  useEffect(() => {
    const list = ref.current;
    if (!list || typeof window.matchMedia !== 'function') return;
    const phone = window.matchMedia(
      '(width < 48rem), (width < 64rem) and (height < 30rem) and (pointer: coarse)',
    );
    const reveal = () => {
      if (!phone.matches || list.scrollWidth <= list.clientWidth) return;
      const selected = list.querySelector<HTMLElement>(
        '[role="tab"][aria-selected="true"], [aria-current="page"]',
      );
      if (!selected || list.dataset.orientation === 'vertical') return;
      const active = selected.closest('[data-erp-route-tab]') ?? selected;
      const dx = tabScrollDelta(
        list.getBoundingClientRect(),
        active.getBoundingClientRect(),
        getComputedStyle(list).direction === 'rtl',
      );
      if (dx) list.scrollBy({ left: dx, behavior: 'instant' });
    };
    const selection = new MutationObserver(reveal);
    const size =
      typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(reveal);
    const observe = () => {
      selection.disconnect();
      size?.disconnect();
      if (!phone.matches) return;
      selection.observe(list, {
        subtree: true,
        attributes: true,
        attributeFilter: ['aria-selected', 'aria-current'],
        childList: true,
      });
      size?.observe(list);
      reveal();
    };
    observe();
    phone.addEventListener('change', observe);
    return () => {
      phone.removeEventListener('change', observe);
      size?.disconnect();
      selection.disconnect();
    };
  }, []);
  return ref;
}
