import { useEffect } from 'react';

// Safari changes the visual viewport while the software keyboard is open,
// even when the layout viewport (and 100dvh) stays the same size.
export function useMobileViewport() {
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const root = document.documentElement;
    const viewport = window.visualViewport;
    const mobile = window.matchMedia('(width < 64rem)');
    const header = document.querySelector<HTMLElement>('[data-erp-header]');
    const reset = () => {
      root.style.removeProperty('--erp-viewport-height');
      root.style.removeProperty('--erp-viewport-top');
      root.style.removeProperty('--erp-header-height');
      delete root.dataset.erpKeyboard;
    };
    const update = () => {
      if (!mobile.matches) return reset();
      const height = viewport?.height ?? window.innerHeight;
      root.style.setProperty('--erp-viewport-height', height + 'px');
      root.style.setProperty(
        '--erp-viewport-top',
        (viewport?.offsetTop ?? 0) + 'px',
      );
      root.style.setProperty(
        '--erp-header-height',
        (header?.offsetHeight ?? 0) + 'px',
      );
      if (window.innerHeight - height > 120 && viewport?.scale === 1)
        root.dataset.erpKeyboard = 'open';
      else delete root.dataset.erpKeyboard;
    };
    const observer =
      typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(update);
    if (header) observer?.observe(header);
    window.addEventListener('resize', update);
    update();
    mobile.addEventListener('change', update);
    viewport?.addEventListener('resize', update);
    viewport?.addEventListener('scroll', update);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', update);
      mobile.removeEventListener('change', update);
      viewport?.removeEventListener('resize', update);
      viewport?.removeEventListener('scroll', update);
      reset();
    };
  }, []);
}
