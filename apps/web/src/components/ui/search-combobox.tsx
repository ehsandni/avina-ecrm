'use client';
import { layoutRect } from '@/lib/handset-viewport';
import {
  useId,
  useRef,
  useState,
  useEffect,
  useLayoutEffect,
  useMemo,
  type ReactNode,
  type CSSProperties,
} from 'react';
import { Check, ChevronDown } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useDisplayLanguage, useUiTranslation } from '@/i18n/locale-context';
import { translateUiText } from '@/i18n/translate';
import type { DisplayLanguage } from '@/i18n/language';
import {
  observeVisualViewport,
  suggestionBounds,
  visibleViewport,
} from './visible-viewport';
export type SearchOption = {
  value: string;
  label: ReactNode;
  englishLabel?: string;
  searchText?: string;
  disabled?: boolean;
};
const VISIBLE_OPTION_COUNT = 6;
export function optionText(node: ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(optionText).join(' ');
  if (node && typeof node === 'object' && 'props' in node)
    return optionText((node.props as { children?: ReactNode }).children);
  return '';
}
export function normalizeOptionSearch(text: string) {
  return text
    .normalize('NFKC')
    .replace(/ي/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/[\u064B-\u065F\u200C]/g, '')
    .trim()
    .toLocaleLowerCase();
}
export function searchOptions(
  options: readonly SearchOption[],
  query: string,
  limit = Number.POSITIVE_INFINITY,
  language: DisplayLanguage = 'fa',
) {
  const key = normalizeOptionSearch(query);
  return options
    .filter(
      (o) =>
        !key ||
        normalizeOptionSearch(
          `${optionText(o.label)} ${o.englishLabel ?? ''} ${o.searchText ?? ''} ${translateUiText(optionText(o.label), language)} ${translateUiText(o.searchText ?? '', language)}`,
        ).includes(key),
    )
    .slice(0, limit);
}
export { dropdownBelowPosition } from './visible-viewport';
export function SearchCombobox({
  id: suppliedId,
  value,
  options,
  onValueChange,
  disabled = false,
  required = false,
  label,
  placeholder = 'جست‌وجو و انتخاب…',
  className,
  selectedLabel,
  onSearchChange,
  onOpenChange,
  remote = false,
  loading = false,
  error,
  footer,
  name,
  invalid,
  describedBy,
  style,
  dataAttributes,
  minDropdownWidth,
}: {
  /** @deprecated All supplied options are scrollable; the viewport is limited to six rows. */
  optionLimit?: number;
  minDropdownWidth?: number | undefined;
  id?: string | undefined;
  value: string;
  options: readonly SearchOption[];
  onValueChange: (value: string) => void;
  disabled?: boolean | undefined;
  required?: boolean | undefined;
  label?: string | undefined;
  placeholder?: string | undefined;
  className?: string | undefined;
  selectedLabel?: ReactNode;
  onSearchChange?: (query: string) => void;
  onOpenChange?: (open: boolean) => void;
  remote?: boolean;
  loading?: boolean;
  error?: ReactNode;
  footer?: ReactNode;
  name?: string | undefined;
  invalid?: boolean | undefined;
  describedBy?: string | undefined;
  style?: CSSProperties | undefined;
  dataAttributes?: Record<string, unknown>;
}) {
  const language = useDisplayLanguage();
  const t = useUiTranslation();
  const generated = useId(),
    id = suppliedId ?? generated,
    input = useRef<HTMLInputElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false),
    [query, setQuery] = useState(''),
    [active, setActive] = useState(0);
  const matches = useMemo(
    () =>
      remote
        ? options
        : searchOptions(options, query, Number.POSITIVE_INFINITY, language),
    [remote, options, query, language],
  );
  const selected = options.find((o) => o.value === value);
  const display = t(
    language === 'en' && selected?.englishLabel?.trim()
      ? selected.englishLabel
      : optionText(selectedLabel ?? selected?.label),
  );
  useEffect(() => {
    input.current?.setCustomValidity(
      required && !value ? t('یک گزینه از فهرست انتخاب کنید.') : '',
    );
  }, [required, value, t]);
  function changeOpen(next: boolean) {
    setOpen(next);
    onOpenChange?.(next);
    if (!next) {
      setQuery('');
      setActive(0);
    }
  }
  useEffect(() => {
    if (!open) return;
    const close = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) {
        setOpen(false);
        setQuery('');
        onOpenChange?.(false);
      }
    };
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, [open, onOpenChange]);
  useLayoutEffect(() => {
    if (!open || !menu.current || !input.current) return;
    const panel = menu.current;
    if (typeof panel.showPopover !== 'function') return;
    if (!panel.matches(':popover-open')) panel.showPopover();
    panel.style.pointerEvents = 'auto';
    const position = () => {
      const rect = layoutRect(input.current!.getBoundingClientRect());
      const rtl = getComputedStyle(input.current!).direction === 'rtl';
      const placement = suggestionBounds(
        rect,
        visibleViewport(),
        rtl,
        minDropdownWidth,
      );
      Object.assign(panel.style, {
        position: 'fixed',
        inset: 'auto',
        margin: '0',
        left: placement.left + 'px',
        width: placement.width + 'px',
        transform: placement.upward ? 'translateY(-100%)' : 'none',
        top: placement.top + 'px',
        overflowY: 'auto',
      });
      const sixthOption = panel.querySelector<HTMLElement>(
        `[role="listbox"] > [role="option"]:nth-child(${VISIBLE_OPTION_COUNT})`,
      );
      // Measure the actual rows, including wrapped labels and panel padding.
      const panelStyle = getComputedStyle(panel);
      const optionHeight = sixthOption
        ? layoutRect(sixthOption.getBoundingClientRect()).bottom -
          layoutRect(panel.getBoundingClientRect()).top +
          panel.scrollTop +
          parseFloat(panelStyle.paddingBottom) +
          parseFloat(panelStyle.borderBottomWidth)
        : panel.scrollHeight +
          parseFloat(panelStyle.borderBottomWidth) +
          parseFloat(panelStyle.borderTopWidth);
      panel.style.maxHeight =
        Math.min(placement.maxHeight, Math.ceil(optionHeight)) + 'px';
    };
    if (
      window.innerWidth >= 1024 &&
      window.innerHeight - input.current.getBoundingClientRect().bottom < 96
    ) {
      input.current.scrollIntoView({ block: 'center' });
    }
    position();
    window.addEventListener('resize', position);
    window.addEventListener('scroll', position, true);
    const stop = observeVisualViewport(position);
    return () => {
      stop();
      window.removeEventListener('resize', position);
      window.removeEventListener('scroll', position, true);
    };
  }, [open, matches, loading, error, minDropdownWidth]);
  useLayoutEffect(() => {
    if (!open || !menu.current) return;
    const panel = menu.current;
    const option = document.getElementById(id + '-option-' + active);
    if (!option) return;
    if (option.offsetTop < panel.scrollTop) panel.scrollTop = option.offsetTop;
    else if (
      option.offsetTop + option.offsetHeight >
      panel.scrollTop + panel.clientHeight
    )
      panel.scrollTop =
        option.offsetTop + option.offsetHeight - panel.clientHeight;
  }, [active, id, open, query]);
  function choose(option: SearchOption) {
    if (option.disabled) return;
    onValueChange(option.value);
    changeOpen(false);
  }
  return (
    <div
      className="relative min-w-0"
      dir="rtl"
      ref={root}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) changeOpen(false);
      }}
    >
      {name ? (
        <input type="hidden" name={name} value={value} disabled={disabled} />
      ) : null}
      <div className="relative" data-wrapped-value={display ? '' : undefined}>
        <input
          {...dataAttributes}
          style={style}
          ref={input}
          id={id}
          role="combobox"
          aria-label={label}
          aria-expanded={open}
          aria-controls={id + '-list'}
          aria-autocomplete="list"
          aria-required={required || undefined}
          aria-invalid={invalid}
          aria-describedby={describedBy}
          aria-activedescendant={
            open && matches[active] ? id + '-option-' + active : undefined
          }
          autoComplete="off"
          disabled={disabled}
          data-search-select="true"
          className={cn(
            'h-11 w-full rounded-xl border border-input bg-surface px-3 pe-9 text-sm text-foreground shadow-xs outline-none placeholder:text-muted-foreground focus:border-primary focus:ring-2 focus:ring-ring/30 disabled:opacity-50',
            className,
          )}
          placeholder={placeholder}
          value={open ? query : display}
          onFocus={() => {
            setQuery('');
            setActive(0);
            changeOpen(true);
            onSearchChange?.('');
          }}
          onClick={() => {
            if (!open) {
              changeOpen(true);
              onSearchChange?.('');
            }
          }}
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(0);
            changeOpen(true);
            onSearchChange?.(e.target.value);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.preventDefault();
              e.stopPropagation();
              changeOpen(false);
            }
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault();
              changeOpen(true);
              setActive((n) =>
                Math.max(
                  0,
                  Math.min(
                    matches.length - 1,
                    n + (e.key === 'ArrowDown' ? 1 : -1),
                  ),
                ),
              );
            }
            if (e.key === 'Enter') {
              e.preventDefault();
              if (open && matches[active]) choose(matches[active]);
              else {
                changeOpen(true);
                onSearchChange?.('');
              }
            }
          }}
        />
        <ChevronDown
          aria-hidden="true"
          className="pointer-events-none absolute end-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
        />
        {display && (
          <span
            aria-hidden="true"
            className="hidden"
            data-field-caption={display}
          />
        )}
      </div>
      {open && !disabled ? (
        <div
          ref={menu}
          data-erp-picker
          popover="manual"
          className="absolute top-full z-50 mt-1 max-h-56 w-full overflow-y-auto overscroll-contain rounded-xl border border-border bg-popover p-1 text-popover-foreground shadow-xl"
        >
          <div role="listbox" id={id + '-list'} aria-label={label}>
            {loading ? (
              <p role="status" className="p-3 text-sm">
                در حال دریافت…
              </p>
            ) : error ? (
              <div role="alert" className="p-3 text-sm">
                {error}
              </div>
            ) : matches.length ? (
              matches.map((o, i) => (
                <button
                  type="button"
                  role="option"
                  key={o.value}
                  id={id + '-option-' + i}
                  disabled={o.disabled}
                  aria-selected={o.value === value}
                  className={cn(
                    'flex min-h-9 w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-start text-sm disabled:opacity-50',
                    i === active ? 'bg-muted' : 'hover:bg-muted',
                    o.value === value && 'font-semibold text-primary',
                  )}
                  onMouseDown={(e) => e.preventDefault()}
                  onMouseEnter={() => setActive(i)}
                  onClick={() => choose(o)}
                >
                  {language === 'en' && o.englishLabel?.trim()
                    ? o.englishLabel
                    : o.label}
                  {o.value === value ? (
                    <Check aria-hidden="true" className="size-4 shrink-0" />
                  ) : null}
                </button>
              ))
            ) : (
              <p role="status" className="p-3 text-sm text-muted-foreground">
                موردی پیدا نشد.
              </p>
            )}
          </div>
          {footer}
        </div>
      ) : null}
    </div>
  );
}
