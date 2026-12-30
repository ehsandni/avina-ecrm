import { layoutScale } from '@/lib/handset-viewport';

/** Fixed elements are positioned in the layout viewport, which also includes
 * the space behind the iOS keyboard. Work in the visible area instead. */
export function visibleViewport() {
  const view = window.visualViewport;
  const width = document.documentElement.clientWidth;
  const scale = layoutScale();
  return {
    left: (view?.offsetLeft ?? 0) / scale,
    top: (view?.offsetTop ?? 0) / scale,
    height: (view?.height ?? window.innerHeight) / scale,
    width: Math.min(width, view?.width ?? width) / scale,
  };
}

export function observeVisualViewport(position: () => void) {
  const view = window.visualViewport;
  view?.addEventListener('resize', position);
  view?.addEventListener('scroll', position);
  return () => {
    view?.removeEventListener('resize', position);
    view?.removeEventListener('scroll', position);
  };
}

export function dropdownBelowPosition(
  triggerBottom: number,
  viewportHeight: number,
) {
  return {
    top: triggerBottom + 4,
    maxHeight: Math.max(40, viewportHeight - triggerBottom - 12),
  };
}

export function suggestionBounds(
  field: Pick<DOMRect, 'top' | 'bottom' | 'left' | 'right' | 'width'>,
  view: ReturnType<typeof visibleViewport>,
  rtl: boolean,
  minimum = 0,
) {
  const edge = 8;
  const gap = 4;
  const narrow = view.width < 1024;
  const width = Math.min(
    Math.max(field.width, minimum, narrow ? 220 : 0),
    Math.max(0, view.width - 2 * edge),
  );
  const left = Math.max(
    view.left + edge,
    Math.min(
      rtl ? field.right - width : field.left,
      view.left + view.width - width - edge,
    ),
  );
  if (!narrow)
    return {
      left,
      width,
      ...dropdownBelowPosition(field.bottom, view.top + view.height),
      upward: false,
    };
  const above = field.top - view.top - edge - gap;
  const below = view.top + view.height - field.bottom - edge - gap;
  const upward = below < 144 && above > below;
  const maxHeight = Math.min(
    Math.max(44, upward ? above : below),
    Math.max(0, view.height - 2 * edge),
  );
  const anchor = upward ? field.top - gap : field.bottom + gap;
  const top = Math.max(
    view.top + edge + (upward ? maxHeight : 0),
    Math.min(anchor, view.top + view.height - edge - (upward ? 0 : maxHeight)),
  );
  return { left, width, top, maxHeight, upward };
}
