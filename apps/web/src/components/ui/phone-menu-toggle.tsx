'use client';

import { ChevronDown, SlidersHorizontal, type LucideIcon } from 'lucide-react';
import { useState } from 'react';

interface PhoneMenuToggleProps {
  controls?: string;
  icon: LucideIcon;
  label: string;
  current?: string | undefined;
  open: boolean;
  onToggle(): void;
}

// Keep one set of navigation links for every screen size, including permission
// checks, selection and keyboard handling. Only the disclosure is phone-only.
export function PhoneMenuToggle({
  controls,
  icon: Icon,
  label,
  current,
  open,
  onToggle,
}: PhoneMenuToggleProps) {
  return (
    <button
      type="button"
      className="hidden"
      data-phone-menu=""
      aria-expanded={open}
      aria-controls={controls}
      onClick={onToggle}
    >
      <Icon aria-hidden="true" className="size-5 shrink-0" />
      <span>{label}</span>
      {current ? <span className="truncate">{current}</span> : null}
      <ChevronDown aria-hidden="true" className="size-5 shrink-0" />
    </button>
  );
}

// Place immediately before the optional filters. The fields remain mounted
// so that collapsing the panel never changes the results or clears a query.
export function PhoneFilterToggle({ active }: { active: number }) {
  const [open, setOpen] = useState(false);
  return (
    <button
      type="button"
      className="hidden"
      data-phone-filters=""
      aria-expanded={open}
      onClick={() => setOpen((value) => !value)}
    >
      <SlidersHorizontal aria-hidden="true" className="size-4 shrink-0" />
      <span>فیلترهای بیشتر</span>
      {active > 0 && <span>{active.toLocaleString('fa-IR')}</span>}
      <ChevronDown aria-hidden="true" className="size-5 shrink-0" />
    </button>
  );
}
