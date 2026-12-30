import { useEffect } from 'react';
import { layoutScale } from '@/lib/handset-viewport';

// Safari changes the visual viewport while the software keyboard is open,
// even when the layout viewport (and 100dvh) stays the same size.
export function useMobileViewport() {
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const root = document.documentElement;
    const viewport = window.visualViewport;
    const mobile = window.matchMedia('(width < 64rem)');
    const header = document.querySelector<HTMLElement>('[data-erp-header]');
    let lastHeight = 0;
    let panelResize: ResizeObserver | undefined;
    const stopReveal = () => {
      panelResize?.disconnect();
      panelResize = undefined;
    };
    const reset = () => {
      lastHeight = 0;
      stopReveal();
      root.style.removeProperty('--erp-viewport-height');
      root.style.removeProperty('--erp-viewport-top');
      root.style.removeProperty('--erp-header-height');
      delete root.dataset.erpKeyboard;
    };
    const update = () => {
      if (!mobile.matches) return reset();
      const scale = layoutScale();
      const height = (viewport?.height ?? window.innerHeight) / scale;
      // Compare widths because a browser in desktop mode may report a
      // viewport scale of one even on a zoomed-out phone.
      const unzoomed =
        viewport && Math.abs(viewport.width - root.clientWidth) <= 1;
      root.style.setProperty('--erp-viewport-height', height + 'px');
      root.style.setProperty(
        '--erp-viewport-top',
        (viewport?.offsetTop ?? 0) / scale + 'px',
      );
      root.style.setProperty(
        '--erp-header-height',
        (header?.offsetHeight ?? 0) + 'px',
      );
      if (window.innerHeight / scale - height > 120 && unzoomed)
        root.dataset.erpKeyboard = 'open';
      else delete root.dataset.erpKeyboard;

      // Some mobile keyboards shrink the whole layout, others only the
      // visual viewport. A frame callback can still see the old sheet size,
      // so wait for the sheet's own layout before revealing the field.
      if (!unzoomed || height > lastHeight) stopReveal();
      else if (height < lastHeight && navigator.maxTouchPoints > 0) {
        const field = document.activeElement;
        const panel = field?.closest('[data-erp-dialog], [data-erp-drawer]');
        if (
          panel &&
          field instanceof HTMLElement &&
          field.matches('input, textarea, [contenteditable="true"]') &&
          !panelResize &&
          typeof ResizeObserver !== 'undefined'
        ) {
          panelResize = new ResizeObserver(() => {
            if (document.activeElement === field)
              field.scrollIntoView({ block: 'nearest', inline: 'nearest' });
          });
          panelResize.observe(panel);
        }
      }
      lastHeight = height;
    };
    const observer =
      typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(update);
    if (header) observer?.observe(header);
    document.addEventListener('focusout', stopReveal);
    window.addEventListener('resize', update);
    window.addEventListener('erp:scalechange', update);
    update();
    mobile.addEventListener('change', update);
    viewport?.addEventListener('resize', update);
    viewport?.addEventListener('scroll', update);
    return () => {
      observer?.disconnect();
      document.removeEventListener('focusout', stopReveal);
      window.removeEventListener('resize', update);
      window.removeEventListener('erp:scalechange', update);
      mobile.removeEventListener('change', update);
      viewport?.removeEventListener('resize', update);
      viewport?.removeEventListener('scroll', update);
      reset();
    };
  }, []);
}
