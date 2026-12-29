import { ChevronDown, type LucideIcon } from 'lucide-react';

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
