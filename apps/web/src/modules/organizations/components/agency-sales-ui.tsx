'use client';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  agencyGradeLabels,
  asAgencyToman,
  type AgencyGrade,
} from '@nora/contracts';
import {
  BadgeCheck,
  CircleUserRound,
  Crown,
  Medal,
  ChevronDown,
  Copy,
  Check,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { MoneyInput } from '@/components/ui/money-input';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/overlays';
import { siteTitle, type Activation } from '../api/agency-sales';

export type SalesTab = 'directory' | 'rules' | 'requests';
export type AgencyPanel = 'profile' | 'wallet' | 'signs' | 'custom';
const gradeUi = {
  NORMAL: {
    icon: CircleUserRound,
    tone: 'bg-slate-100 text-slate-600 border-slate-200',
  },
  SILVER: { icon: Medal, tone: 'bg-blue-50 text-blue-700 border-blue-200' },
  GOLD: {
    icon: BadgeCheck,
    tone: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  CUSTOM: {
    icon: Crown,
    tone: 'bg-violet-50 text-violet-800 border-violet-200',
  },
};
export function GradeBadge({
  grade,
  onClick,
  name,
}: {
  grade: AgencyGrade;
  onClick?: (() => void) | undefined;
  name?: string;
}) {
  const { icon: Icon, tone } = gradeUi[grade];
  const style =
    'inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-3 py-1.5 text-xs font-bold ' +
    tone;
  const content = (
    <>
      <Icon className="size-4" aria-hidden />
      {agencyGradeLabels[grade]}
    </>
  );
  return onClick ? (
    <button
      type="button"
      className={style + ' hover:brightness-95 focus-visible:outline-2'}
      onClick={onClick}
      aria-label={`تغییر گرید ${name}، ${agencyGradeLabels[grade]}`}
    >
      {content}
      <ChevronDown className="size-3" aria-hidden />
    </button>
  ) : (
    <span className={style}>{content}</span>
  );
}
export function RialField({
  label,
  value,
  onChange,
  disabled = false,
}: {
  label: string;
  value: string;
  onChange: (s: string) => void;
  disabled?: boolean;
}) {
  return (
    <label className="grid min-w-0 gap-1 text-sm font-semibold">
      <span>
        {label}{' '}
        <small className="font-normal text-muted-foreground">ریال</small>
      </span>
      <MoneyInput
        value={value}
        aria-label={label}
        disabled={disabled}
        onValueChange={(s) => {
          if (/^(?:0|[1-9]\d{0,19})?$/.test(s)) onChange(s);
        }}
      />
      <span className="text-xs font-normal text-muted-foreground">
        {asAgencyToman(value || '0')}
      </span>
    </label>
  );
}
export function AgencyOverlay({
  title,
  description,
  children,
  close,
  busy = false,
}: {
  title: string;
  description: string;
  children: ReactNode;
  close: () => void;
  busy?: boolean;
}) {
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) close();
      }}
    >
      <DialogContent
        dir="rtl"
        className="w-[min(94vw,52rem)] max-w-[52rem] max-h-[94dvh] overflow-y-auto p-4 sm:p-6"
        onInteractOutside={(event) => event.preventDefault()}
      >
        <div className="grid gap-2 pe-8">
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </div>
        <div className="grid min-w-0 gap-4">{children}</div>
      </DialogContent>
    </Dialog>
  );
}
export function useSalesLoad<T>(load: () => Promise<T>) {
  const [state, setState] = useState<{ data?: T; error?: string }>({}),
    [key, reload] = useState(0);
  useEffect(() => {
    let mounted = true;
    void load()
      .then((data) => {
        if (mounted) setState({ data });
      })
      .catch((e: unknown) => {
        if (mounted)
          setState({
            error:
              e instanceof Error ? e.message : 'دریافت اطلاعات ناموفق بود.',
          });
      });
    return () => {
      mounted = false;
    };
  }, [load, key]);
  return { ...state, refresh: () => reload((k) => k + 1) };
}
export function useAgencyAction() {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    saving = useRef(false);
  const run = async (action: () => Promise<void>) => {
    if (saving.current) return;
    saving.current = true;
    setBusy(true);
    setError('');
    try {
      await action();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'عملیات انجام نشد.');
    } finally {
      saving.current = false;
      setBusy(false);
    }
  };
  return { busy, error, run };
}
export function SalesError({ message }: { message?: string | undefined }) {
  return message ? (
    <p
      role="alert"
      className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800"
    >
      {message}
    </p>
  ) : null;
}
export function ActivationLinks({ value }: { value: Activation }) {
  const [copied, setCopied] = useState(''),
    [manual, setManual] = useState('');
  if (value.existing)
    return (
      <p role="status">
        دسترسی با ساین قبلی فعال است. <bdi>{value.existing}</bdi>
      </p>
    );
  if (!value.links?.length) return null;
  return (
    <section className="grid gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900">
      <b>
        ساین <bdi>{value.sign?.username}</bdi> آماده است
      </b>
      <p>
        یکی از لینک‌ها را فقط به صاحب ساین بدهید. لینک یک‌بارمصرف است و تا ۱۵
        دقیقه اعتبار دارد.
      </p>
      <div className="flex flex-wrap gap-2">
        {value.links.map((item) => (
          <Button
            variant="outline"
            type="button"
            key={item.site}
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(item.url);
                setCopied(item.site);
                setManual('');
              } catch {
                setManual(item.url);
              }
            }}
          >
            {copied === item.site ? (
              <Check className="size-4" />
            ) : (
              <Copy className="size-4" />
            )}{' '}
            {copied === item.site ? 'کپی شد' : 'کپی لینک'}{' '}
            {siteTitle[item.site]}
          </Button>
        ))}
      </div>
      {manual && (
        <input
          dir="ltr"
          readOnly
          value={manual}
          aria-label="لینک فعال‌سازی"
          onFocus={(e) => e.target.select()}
        />
      )}
    </section>
  );
}
