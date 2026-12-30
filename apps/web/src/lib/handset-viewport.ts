interface WindowSize {
  layoutWidth: number;
  screenWidth: number;
  screenHeight: number;
  visibleWidth: number;
  viewportScale: number;
}

/**
 * Some mobile browsers lay out a page at 980px even with width=device-width.
 * Multiplying visualViewport.width by its scale cancels the user's pinch
 * magnification. Never compensate for a user zoom on a normal layout.
 */
export function handsetScale({
  layoutWidth,
  screenWidth,
  screenHeight,
  visibleWidth,
  viewportScale,
}: WindowSize): number {
  if (layoutWidth < 640 || layoutWidth >= 1024) return 1;
  const fittedWidth = Math.round(visibleWidth * viewportScale);
  const target = Math.min(screenWidth, fittedWidth);
  if (!Number.isFinite(target) || target < 320) return 1;
  if (target < layoutWidth - 2 && Math.min(target, screenHeight) < 600)
    return layoutWidth / target;

  // A desktop-mode phone can mask both the scale and the screen dimensions.
  // Limit the fallback to its fixed virtual width and a tall phone display.
  if (
    layoutWidth === 980 &&
    screenWidth === layoutWidth &&
    screenHeight / screenWidth >= 1.7 &&
    fittedWidth === layoutWidth
  )
    return layoutWidth / 390;
  return 1;
}

export function layoutScale() {
  return typeof document === 'undefined'
    ? 1
    : Number(document.documentElement?.dataset?.erpScale) || 1;
}

/** getBoundingClientRect and pointer events use viewport coordinates.
 * Fixed offsets, scroll distances and offsetWidth use local CSS pixels. */
export function layoutRect(box: DOMRect) {
  const scale = layoutScale();
  if (scale === 1) return box;
  return new DOMRect(
    box.left / scale,
    box.top / scale,
    box.width / scale,
    box.height / scale,
  );
}

export function layoutPoint(x: number, y: number) {
  const scale = layoutScale();
  return { x: x / scale, y: y / scale };
}

export function layoutViewport() {
  const scale = layoutScale();
  return {
    width: window.innerWidth / scale,
    height: window.innerHeight / scale,
  };
}
