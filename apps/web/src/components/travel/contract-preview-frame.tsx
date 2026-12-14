'use client';

import { useLayoutEffect, useRef, useState } from 'react';

// Keep the print layout wide enough for the letterhead, without changing its HTML or PDF.
const paperWidth = 820;

export function ContractPreviewFrame({
  title,
  html,
  className,
}: {
  title: string;
  html: string;
  className: string | undefined;
}) {
  const viewport = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [enlarged, setEnlarged] = useState(false);

  useLayoutEffect(() => {
    const node = viewport.current;
    if (!node) return;
    const measure = () => setWidth(node.clientWidth);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const canZoom = width > 0 && width < paperWidth;
  const scale = canZoom && !enlarged ? width / paperWidth : 1;

  return (
    <div className={`flex min-w-0 flex-col overflow-hidden ${className ?? ''}`}>
      {canZoom && (
        <button
          type="button"
          className="min-h-11 w-full shrink-0 border-b border-border bg-background px-3 text-sm font-medium text-primary"
          onClick={() => setEnlarged((value) => !value)}
        >
          {enlarged ? 'کوچک‌نمایی' : 'بزرگ‌نمایی'}
        </button>
      )}
      <div
        ref={viewport}
        dir="rtl"
        className="min-h-0 w-full flex-1 overflow-x-auto overflow-y-hidden"
      >
        <div
          className="relative h-full overflow-hidden"
          style={{ width: canZoom && enlarged ? paperWidth : '100%' }}
        >
          <iframe
            title={title}
            sandbox="allow-same-origin allow-modals"
            srcDoc={html}
            className="absolute top-0 right-0 block max-w-none origin-top-right border-0"
            style={{
              width: canZoom ? paperWidth : '100%',
              height: `${100 / scale}%`,
              transform: `scale(${scale})`,
            }}
          />
        </div>
      </div>
    </div>
  );
}
