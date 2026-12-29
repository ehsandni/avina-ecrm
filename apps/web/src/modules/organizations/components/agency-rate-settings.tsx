'use client';
import { useState, useCallback } from 'react';
import {
  agencyGrades,
  commissionBands,
  commissionBandLabels,
  zeroAgencyAmounts,
  type AgencyRule,
  type AgencyGrade,
  asAgencyToman,
} from '@nora/contracts';
import { CalendarRange, Settings2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { DatePicker } from '@/components/ui/date-picker';
import { Input } from '@/components/ui/form-controls';
import { toursApi } from '@/modules/ticket-catalog/api/tours';
import { masterDataApi } from '@/modules/master-data/api/client';
import type { AgencySalesClient } from '../api/agency-sales';
import {
  AgencyOverlay,
  GradeBadge,
  RialField,
  SalesError,
  useSalesLoad,
  useAgencyAction,
} from './agency-sales-ui';

function newRule(grade: AgencyRule['grade'], id?: string): AgencyRule {
  return {
    id: '',
    grade,
    organizationId: id ?? null,
    version: 0,
    enabled: true,
    ...zeroAgencyAmounts(),
    validFrom: null,
    validTo: null,
    departureFrom: null,
    departureTo: null,
    destinationId: null,
    tourId: null,
  };
}
const limited = (r: AgencyRule) =>
  !!(
    r.validFrom ||
    r.validTo ||
    r.departureFrom ||
    r.departureTo ||
    r.destinationId ||
    r.tourId
  );
const dates = [
  ['validFrom', 'شروع اعتبار'],
  ['validTo', 'پایان اعتبار'],
  ['departureFrom', 'حرکت از'],
  ['departureTo', 'حرکت تا'],
] as const;

function RuleEditor({
  initial,
  close,
  client,
  saved,
}: {
  initial: AgencyRule;
  close: () => void;
  client: AgencySalesClient;
  saved: () => void;
}) {
  const [row, setRow] = useState(initial),
    [search, setSearch] = useState(''),
    [scope, setScope] = useState(limited(initial));
  const { run, busy, error } = useAgencyAction();
  const cities = useSalesLoad(
    useCallback(
      async () =>
        scope
          ? (
              await masterDataApi.list('cities', {
                search,
                status: 'active',
                sortBy: 'name',
                sortDirection: 'asc',
                page: 1,
                pageSize: 100,
              })
            ).data
          : [],
      [scope, search],
    ),
  );
  const tours = useSalesLoad(
    useCallback(
      async () => (scope ? (await toursApi.packages()).data : []),
      [scope],
    ),
  );
  const patch = (fields: Partial<AgencyRule>) =>
    setRow((prev) => ({ ...prev, ...fields }));
  const submit = () =>
    run(async () => {
      await client.saveRule({
        ...row,
        adult: row.adult || '0',
        childNoBed: row.childNoBed || '0',
        childWithBed: row.childWithBed || '0',
        infant: row.infant || '0',
      });
      saved();
      close();
    });
  return (
    <AgencyOverlay
      close={close}
      busy={busy}
      title="تنظیم مبلغ اضافه"
      description="مبلغ ثابت هر نفر فقط یک‌بار به کمیسیون پایه او اضافه می‌شود."
    >
      <GradeBadge grade={row.grade} />
      <div className="grid gap-3 sm:grid-cols-2">
        {commissionBands.map((band) => (
          <RialField
            key={band}
            label={commissionBandLabels[band]}
            value={row[band]}
            onChange={(amount) => patch({ [band]: amount })}
          />
        ))}
      </div>
      <button
        type="button"
        className="flex items-center gap-2 text-sm text-primary"
        aria-expanded={scope}
        onClick={() => setScope(!scope)}
      >
        <CalendarRange className="size-4" />
        محدوده اعتبار، مقصد و حرکت {scope ? '−' : '+'}
      </button>
      {scope && (
        <div className="grid gap-3 rounded-xl border p-3 sm:grid-cols-2">
          {dates.map(([key, label]) => (
            <label key={key} className="grid gap-1 text-xs">
              {label}
              <DatePicker
                withinDialog
                name={key}
                value={row[key] ?? ''}
                onChange={(value) => patch({ [key]: value || null })}
              />
            </label>
          ))}
          <label className="grid gap-1 text-xs">
            مقصد
            <Input
              placeholder="جست‌وجوی شهر"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <select
              aria-label="انتخاب شهر مقصد"
              className="h-10 min-w-0 rounded-lg border bg-background px-2"
              value={row.destinationId ?? ''}
              onChange={(e) => patch({ destinationId: e.target.value || null })}
            >
              <option value="">همه شهرها</option>
              {row.destinationId &&
                !cities.data?.some((r) => r.id === row.destinationId) && (
                  <option value={row.destinationId}>مقصد ذخیره‌شده</option>
                )}
              {cities.data?.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
          </label>
          <label className="grid content-end gap-1 text-xs">
            تور
            <select
              className="h-10 min-w-0 max-w-full rounded-lg border bg-background px-2"
              value={row.tourId ?? ''}
              onChange={(e) => patch({ tourId: e.target.value || null })}
            >
              <option value="">همه تورها</option>
              {row.tourId && !tours.data?.some((r) => r.id === row.tourId) && (
                <option value={row.tourId}>تور ذخیره‌شده</option>
              )}
              {tours.data?.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </label>
          <SalesError message={tours.error || cities.error} />
        </div>
      )}
      {row.id && (
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={row.enabled}
            onChange={(e) => patch({ enabled: e.target.checked })}
          />
          فعال
        </label>
      )}
      <SalesError message={error} />
      <div className="flex justify-end gap-2">
        <Button variant="outline" type="button" disabled={busy} onClick={close}>
          انصراف
        </Button>
        <Button disabled={busy} onClick={() => void submit()}>
          ذخیره کمیسیون
        </Button>
      </div>
    </AgencyOverlay>
  );
}
function PriceBand({
  rule,
  edit,
}: {
  rule: AgencyRule;
  edit?: (() => void) | undefined;
}) {
  return (
    <div className="grid items-center gap-3 border-t py-3 md:grid-cols-[1fr_auto]">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {commissionBands.map((band) => (
          <div key={band} className="grid gap-1">
            <small className="text-muted-foreground">
              {commissionBandLabels[band]}
            </small>
            <b className="text-sm">
              {BigInt(rule[band]).toLocaleString('fa-IR')} ریال
            </b>
            <small className="text-muted-foreground">
              {asAgencyToman(rule[band])}
            </small>
          </div>
        ))}
      </div>
      {edit && (
        <Button variant="outline" size="sm" onClick={edit}>
          <Settings2 className="size-4" />
          {rule.enabled ? 'تغییر مبلغ' : 'غیرفعال'}
        </Button>
      )}
    </div>
  );
}
export function AgencyRateSettings({
  client,
  canEdit,
  organizationId,
}: {
  client: AgencySalesClient;
  canEdit: boolean;
  organizationId?: string;
}) {
  const [editor, setEditor] = useState<AgencyRule>();
  const { data, error, refresh } = useSalesLoad(
    useCallback(() => client.rules(organizationId), [client, organizationId]),
  );
  const grades: readonly AgencyGrade[] = organizationId
    ? ['CUSTOM']
    : agencyGrades;
  if (error) return <SalesError message={error} />;
  if (!data) return <p role="status">در حال دریافت…</p>;
  return (
    <div className="grid gap-3">
      <div className="rounded-xl border bg-card p-4">
        <h2 className="font-bold">
          {organizationId ? 'توافق اختصاصی این آژانس' : 'گرید و کمیسیون فروش'}
        </h2>
        <p className="mt-1 text-sm leading-7 text-muted-foreground">
          مبالغ بین تمام شرکت‌ها مشترک‌اند. مسافری که کمیسیون پایه ندارد، اضافه
          هم نمی‌گیرد. از بین مبلغ‌های هم‌زمان فقط یک مورد به ترتیب اولویت تور،
          مقصد، بازه حرکت و اعتبار اعمال می‌شود.
        </p>
      </div>
      {grades.map((grade) => {
        const scoped = data.filter((r) => r.grade === grade);
        const main = scoped.find((r) => r.enabled && !limited(r));
        return (
          <section className="rounded-xl border bg-card px-4" key={grade}>
            <div className="flex flex-wrap items-center justify-between gap-2 py-3">
              <GradeBadge grade={grade} />
              {grade === 'NORMAL' ? (
                <span className="text-sm text-muted-foreground">
                  پیش‌فرض همه آژانس‌ها، فقط کمیسیون پایه
                </span>
              ) : grade === 'CUSTOM' && !organizationId ? (
                <span className="text-sm text-muted-foreground">
                  مبلغ را در پرونده هر آژانس تنظیم کنید.
                </span>
              ) : canEdit ? (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setEditor(newRule(grade, organizationId))}
                >
                  افزودن بازه یا مقصد
                </Button>
              ) : null}
            </div>
            {grade !== 'NORMAL' && (grade !== 'CUSTOM' || organizationId) && (
              <>
                <PriceBand
                  rule={main ?? newRule(grade, organizationId)}
                  edit={
                    canEdit
                      ? () => setEditor(main ?? newRule(grade, organizationId))
                      : undefined
                  }
                />
                {scoped
                  .filter((r) => r !== main)
                  .map((r) => (
                    <div
                      key={r.id}
                      className="rounded-xl bg-muted/40 px-3 pt-2 mb-3"
                    >
                      <div className="flex flex-wrap gap-2 text-xs">
                        {!r.enabled && <b>غیرفعال</b>}
                        {r.tourId && <span>تور مشخص</span>}
                        {r.destinationId && <span>مقصد مشخص</span>}
                        {dates.map(([key, label]) =>
                          r[key] ? (
                            <span key={key}>
                              {label} <bdi>{r[key]}</bdi>
                            </span>
                          ) : null,
                        )}
                      </div>
                      <PriceBand
                        rule={r}
                        edit={canEdit ? () => setEditor(r) : undefined}
                      />
                    </div>
                  ))}
              </>
            )}
          </section>
        );
      })}
      {editor && (
        <RuleEditor
          initial={editor}
          close={() => setEditor(undefined)}
          saved={refresh}
          client={client}
        />
      )}
    </div>
  );
}
