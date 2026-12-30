import { fitHandsetStyles } from './lib/handset-styles';
import { handsetScale } from './lib/handset-viewport';

// Run before hydration so the login form and the authenticated shell share
// one coordinate system. Never set the browser's zoom or restrict pinch zoom.
function watchHandsetViewport(view: VisualViewport) {
  const root = document.documentElement;
  let previous = 1;
  let printing = false;
  let restore: (() => void) | undefined;

  function apply(scale: number) {
    if (scale === previous) return;
    restore?.();
    restore = undefined;
    delete root.dataset.erpScale;
    root.style.removeProperty('--erp-layout-scale');
    if (scale !== 1) {
      restore = fitHandsetStyles(scale);
      root.dataset.erpScale = String(scale);
      root.style.setProperty('--erp-layout-scale', String(scale));
    }
    previous = scale;
    window.dispatchEvent(new Event('erp:scalechange'));
  }

  function update() {
    if (printing) return;
    apply(
      handsetScale({
        layoutWidth: root.clientWidth,
        screenWidth: screen.width,
        screenHeight: screen.height,
        visibleWidth: view.width,
        viewportScale: view.scale,
      }),
    );
  }

  update();
  window.addEventListener('pageshow', update);
  window.addEventListener('resize', update);
  view.addEventListener('resize', update);
  window.addEventListener('beforeprint', () => {
    printing = true;
    apply(1);
  });
  window.addEventListener('afterprint', () => {
    printing = false;
    update();
  });
}

if (
  window.visualViewport &&
  window.top === window &&
  navigator.maxTouchPoints > 0 &&
  matchMedia('(pointer: coarse) and (hover: none)').matches &&
  CSS.supports('zoom', '2')
) {
  watchHandsetViewport(window.visualViewport);
}
