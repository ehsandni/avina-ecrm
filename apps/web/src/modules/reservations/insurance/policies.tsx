'use client';
import { useEffect, useState } from 'react';
import {
  Download,
  Plus,
  Search,
  FilePenLine,
  History,
  ShieldCheck,
} from 'lucide-react';
import type {
  InsuranceDraftInputV1,
  InsurancePassengerInputV1,
  InsurancePolicyRowV1,
} from '@nora/contracts';
import { Button } from '@/components/ui/button';
import { Input, Textarea } from '@/components/ui/form-controls';
import { NativeSearchSelect } from '@/components/ui/native-search-select';
import { DatePicker } from '@/components/ui/date-picker';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/overlays';
import {
  insuranceRequest,
  insuranceStatusLabels,
  type InsuranceCandidate,
  type InsuranceListResponse,
  type InsuranceSettingsResponse,
  type InsuranceProviderCatalog,
} from './client';
import styles from './workspace.module.css';
import {
  InsurancePassengerFields,
  InsuranceInputGuide,
} from './passenger-fields';
import { currencySymbol } from '@/lib/currency-symbol';
import { InsurancePolicyPdfLink } from './policy-pdf-link';
import { StandaloneInsuranceDraft } from './standalone-draft';

const emptyFilter = {
  search: '',
  status: 'ALL',
  destinationCode: '',
  dateBasis: 'CREATED',
  from: '',
  to: '',
};
type InsuranceHistory = {
  version: number;
  action: string;
  createdAt: string;
  snapshot?: {
    previousError?: string | null;
    policyNumber?: string | null;
    reason?: string;
    confirmationReference?: string;
  };
};
export function InsurancePolicies({
  branches,
}: {
  branches: { id: string; name?: string }[];
}) {
  const [filter, setFilter] = useState(emptyFilter);
  const [query, setQuery] = useState(emptyFilter);
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const refresh = () => setRevision((value) => value + 1);
    window.addEventListener('focus', refresh);
    return () => window.removeEventListener('focus', refresh);
  }, []);
  const [result, setResult] = useState<InsuranceListResponse | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const pending = result?.data.some(
    (row) => row.automatic && row.status === 'DRAFT',
  );
  useEffect(() => {
    if (loading || !pending) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'hidden') return;
      setLoading(true);
      setRevision((current) => current + 1);
    }, 3000);
    return () => window.clearInterval(timer);
  }, [loading, pending]);
  const [cancellation, setCancellation] = useState<InsurancePolicyRowV1 | null>(
    null,
  );
  const [adding, setAdding] = useState(false);
  const [standalone, setStandalone] = useState<{
    policy?: InsurancePolicyRowV1;
  } | null>(null);
  const [search, setSearch] = useState('');
  const [candidates, setCandidates] = useState<InsuranceCandidate[]>([]);
  const [searching, setSearching] = useState(false);
  const [countryNames, setCountryNames] = useState<Record<string, string>>({});
  const [planNames, setPlanNames] = useState<Record<string, string>>({});
  useEffect(() => {
    let active = true;
    Promise.all(
      branches.map((branch) =>
        insuranceRequest<InsuranceSettingsResponse>(
          'settings?' + new URLSearchParams({ branchId: branch.id }),
        ),
      ),
    )
      .then((settings) => {
        if (!active) return;
        setCountryNames(
          Object.fromEntries(
            settings.flatMap((s) =>
              s.config.countries.map((c) => [
                c.providerCountryCode,
                c.providerCountryName,
              ]),
            ),
          ),
        );
        setPlanNames(
          Object.fromEntries(
            settings.flatMap((s, i) =>
              s.config.countries.flatMap((c) =>
                c.plans.map((p) => [
                  branches[i]!.id +
                    ':' +
                    c.providerCountryCode +
                    ':' +
                    p.providerPlanCode,
                  p.title,
                ]),
              ),
            ),
          ),
        );
      })
      .catch(() => {
        /* Stored provider codes remain visible if optional names cannot load. */
      });
    return () => {
      active = false;
    };
  }, [branches]);
  const [target, setTarget] = useState<
    InsuranceCandidate | InsurancePolicyRowV1 | null
  >(null);
  const [history, setHistory] = useState<InsuranceHistory[] | null>(null);
  useEffect(() => {
    let active = true;
    insuranceRequest<InsuranceListResponse>(
      'policies?' + new URLSearchParams({ ...query, page: String(page) }),
    )
      .then((r) => {
        if (active) {
          setResult(r);
          setError('');
        }
      })
      .catch((e) => {
        if (active) {
          setError(e.message);
          setResult(null);
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [query, page, revision]);
  async function findCandidates() {
    setSearching(true);
    setError('');
    try {
      setCandidates(
        (
          await insuranceRequest<{ data: InsuranceCandidate[] }>(
            'candidates?' + new URLSearchParams({ search }),
          )
        ).data,
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : 'جست‌وجو انجام نشد.');
    } finally {
      setSearching(false);
    }
  }
  async function showHistory(id: string) {
    try {
      setHistory(
        (
          await insuranceRequest<{
            data: InsuranceHistory[];
          }>('policies/' + id + '/history')
        ).data,
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : 'سوابق دریافت نشد.');
    }
  }
  function exportPage() {
    const cells = [
      [
        'شماره قرارداد',
        'مسافر',
        'شماره بیمه‌نامه',
        'وضعیت',
        'کشور',
        'طرح',
        'تاریخ سفر',
        'مدت',
        'مبلغ',
        'ارز',
      ],
      ...(result?.data ?? []).map((r) => [
        r.contractNumber,
        r.passengerName,
        r.policyNumber ?? '',
        insuranceStatusLabels[r.status],
        r.destinationCode,
        r.planCode,
        r.departureDate,
        String(r.durationDays),
        r.amount ?? '',
        r.currencyCode ?? '',
      ]),
    ];
    const csv = cells
      .map((row) =>
        row
          .map(
            (cell) =>
              '"' +
              (/^[=+@\-\t\r]/.test(cell) ? "'" : '') +
              cell.replaceAll('"', '""') +
              '"',
          )
          .join(','),
      )
      .join('\r\n');
    const url = URL.createObjectURL(
      new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8' }),
    );
    const link = document.createElement('a');
    link.href = url;
    link.download = 'insurance-policies-page.csv';
    link.click();
    URL.revokeObjectURL(url);
  }
  const statusCount = (status: string) =>
    result?.totals
      .filter((t) => t.status === status)
      .reduce((n, t) => n + t.count, 0) ?? 0;
  return (
    <div className={styles.stack}>
      <div className={styles.toolbar}>
        <h2>مدیریت و اصلاح بیمه‌نامه‌ها</h2>
        <div className={styles.actions}>
          <Button
            variant="outline"
            onClick={exportPage}
            disabled={loading || !result?.data.length}
          >
            <Download size={16} />
            خروجی صفحه
          </Button>
          <Button
            disabled={!result?.canManage}
            onClick={() => setStandalone({})}
          >
            <Plus size={16} />
            درخواست بیمه
          </Button>
          <Button
            variant="outline"
            disabled={!result?.canManage}
            onClick={() => {
              setAdding(true);
              setCandidates([]);
              setSearch('');
            }}
          >
            <Plus size={16} />
            بیمه از قرارداد
          </Button>
        </div>
      </div>
      <InsuranceInputGuide standalone />
      <div className={styles.metrics}>
        {[
          ['بیمه‌نامه‌ها', result?.count ?? 0],
          ['صادرشده', statusCount('ISSUED')],
          ['پیش‌نویس', statusCount('DRAFT')],
          [
            'نیازمند بررسی',
            statusCount('INPUT_ERROR') + statusCount('PROVIDER_ERROR'),
          ],
        ].map(([label, count]) => (
          <div className={styles.card} key={label}>
            <span className={styles.muted}>{label}</span>
            <strong>{count}</strong>
          </div>
        ))}
      </div>
      <form
        className={styles.card}
        onSubmit={(e) => {
          e.preventDefault();
          setLoading(true);
          setError('');
          setQuery({ ...filter });
          setPage(1);
        }}
      >
        <div className={styles.filters}>
          <label>
            شماره قرارداد یا بیمه‌نامه
            <Input
              value={filter.search}
              onChange={(e) => setFilter({ ...filter, search: e.target.value })}
            />
          </label>
          <label>
            وضعیت
            <NativeSearchSelect
              value={filter.status}
              onChange={(e) => setFilter({ ...filter, status: e.target.value })}
            >
              <option value="ALL">همه موارد</option>
              {Object.entries(insuranceStatusLabels).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </NativeSearchSelect>
          </label>
          <label>
            کشور
            <NativeSearchSelect
              value={filter.destinationCode}
              onChange={(e) =>
                setFilter({ ...filter, destinationCode: e.target.value })
              }
            >
              <option value="">همه کشورها</option>
              {Object.entries(countryNames).map(([code, name]) => (
                <option key={code} value={code}>
                  {name}
                </option>
              ))}
            </NativeSearchSelect>
          </label>
          <label>
            مبنای تاریخ
            <NativeSearchSelect
              value={filter.dateBasis}
              onChange={(e) =>
                setFilter({ ...filter, dateBasis: e.target.value })
              }
            >
              <option value="CREATED">تاریخ ثبت</option>
              <option value="TRAVEL">تاریخ سفر</option>
              <option value="ISSUED">تاریخ صدور</option>
            </NativeSearchSelect>
          </label>
          <label>
            از تاریخ
            <DatePicker
              value={filter.from}
              onChange={(from) => setFilter({ ...filter, from })}
            />
          </label>
          <label>
            تا تاریخ
            <DatePicker
              value={filter.to}
              onChange={(to) => setFilter({ ...filter, to })}
            />
          </label>
          <Button type="submit" disabled={loading}>
            <Search size={16} />
            جست‌وجو
          </Button>
        </div>
      </form>
      {error && (
        <p role="alert" className={styles.error}>
          {error}
        </p>
      )}
      <section className={styles.card} aria-busy={loading}>
        {loading ? (
          <p>در حال دریافت بیمه‌نامه‌ها…</p>
        ) : !result?.data.length ? (
          <div className={styles.empty}>
            <ShieldCheck size={36} />
            <p>بیمه‌نامه‌ای با این فیلترها یافت نشد.</p>
          </div>
        ) : (
          <div className={styles.tableWrap}>
            <table className={`${styles.table} ${styles.policyTable}`}>
              <thead>
                <tr>
                  {[
                    'شماره قرارداد',
                    'مسافر',
                    'شماره بیمه‌نامه',
                    'وضعیت',
                    'کشور / طرح',
                    'تاریخ سفر',
                    'مدت سفر',
                    'مبلغ بیمه‌نامه',
                    'تاریخ صدور',
                    'عملیات',
                  ].map((h) => (
                    <th key={h}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {result.data.map((row) => (
                  <tr key={row.id}>
                    <td dir="auto">
                      {row.contractNumber ||
                        (row.standalone ? 'بدون قرارداد' : '')}
                    </td>
                    <td>{row.passengerName}</td>
                    <td dir="ltr" title={row.policyNumber ?? undefined}>
                      {row.policyNumber?.split('/').filter(Boolean).at(-1) ??
                        ''}
                    </td>
                    <td>
                      <span
                        className={
                          row.status === 'ISSUED'
                            ? styles.goodBadge
                            : styles.badge
                        }
                      >
                        {row.automatic && row.status === 'DRAFT'
                          ? 'در حال پردازش'
                          : insuranceStatusLabels[row.status]}
                      </span>
                      {row.sandbox && <small>آزمایشی</small>}
                      {row.lastError && <small>{row.lastError}</small>}
                    </td>
                    <td>
                      {countryNames[row.destinationCode] ?? row.destinationCode}
                      <small>
                        {planNames[
                          row.branchId +
                            ':' +
                            row.destinationCode +
                            ':' +
                            row.planCode
                        ] ?? row.planCode}
                      </small>
                    </td>
                    <td dir="ltr">{row.departureDate}</td>
                    <td>{row.durationDays} روز</td>
                    <td dir="ltr">
                      {row.amount === null
                        ? '—'
                        : row.amount +
                          ' ' +
                          currencySymbol(row.currencyCode ?? '')}
                    </td>
                    <td dir="ltr">{row.issuedAt?.slice(0, 10) ?? '—'}</td>
                    <td>
                      <div className={styles.policyActions}>
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={
                            !result.canManage ||
                            ![
                              'DRAFT',
                              'INPUT_ERROR',
                              'PROVIDER_ERROR',
                            ].includes(row.status)
                          }
                          onClick={() =>
                            row.standalone
                              ? setStandalone({ policy: row })
                              : setTarget(row)
                          }
                        >
                          <FilePenLine size={15} />
                          اصلاح
                        </Button>
                        {result.canManage && row.status === 'ISSUED' && (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => setCancellation(row)}
                          >
                            ابطال بیمه
                          </Button>
                        )}
                        {result.canManage && row.status === 'CANCELLED' && (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() =>
                              row.standalone
                                ? setStandalone({ policy: row })
                                : setTarget(row)
                            }
                          >
                            صدور مجدد
                          </Button>
                        )}
                        <InsurancePolicyPdfLink policy={row} />
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => void showHistory(row.id)}
                        >
                          <History size={15} />
                          سوابق
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className={styles.toolbar}>
          <span className={styles.muted}>جمع مبلغ بیمه‌نامه‌های صادرشده</span>
          <div className={styles.actions}>
            {result?.totals
              .filter((t) => t.status === 'ISSUED' && t.amount !== null)
              .map((t) => (
                <strong dir="ltr" key={t.currencyCode}>
                  {t.amount} {currencySymbol(t.currencyCode ?? '')}
                </strong>
              ))}
          </div>
        </div>
        <div className={styles.toolbar}>
          <span className={styles.muted}>{result?.count ?? 0} مورد</span>
          <div className={styles.actions}>
            <Button
              variant="outline"
              disabled={loading || page <= 1}
              onClick={() => {
                setLoading(true);
                setPage(page - 1);
              }}
            >
              قبلی
            </Button>
            <span>{page}</span>
            <Button
              variant="outline"
              disabled={
                loading ||
                page * (result?.pageSize ?? 15) >= (result?.count ?? 0)
              }
              onClick={() => {
                setLoading(true);
                setPage(page + 1);
              }}
            >
              بعدی
            </Button>
          </div>
        </div>
      </section>
      <Dialog
        open={standalone !== null}
        onOpenChange={(open) => {
          if (!open) setStandalone(null);
        }}
      >
        <DialogContent>
          <DialogTitle>
            {standalone?.policy ? 'اصلاح بیمه مستقل' : 'درخواست بیمه مستقل'}
          </DialogTitle>
          <DialogDescription>اطلاعات کامل متقاضی و سفر</DialogDescription>
          {standalone && (
            <StandaloneInsuranceDraft
              branches={branches}
              {...(standalone.policy ? { policy: standalone.policy } : {})}
              saved={() => {
                setStandalone(null);
                setLoading(true);
                setRevision((n) => n + 1);
              }}
            />
          )}
        </DialogContent>
      </Dialog>
      <Dialog open={adding} onOpenChange={setAdding}>
        <DialogContent>
          <DialogTitle>آماده‌سازی درخواست بیمه</DialogTitle>
          <DialogDescription>
            مسافرانی که بیمه در قراردادشان انتخاب شده است.
          </DialogDescription>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void findCandidates();
            }}
            className={styles.actions}
          >
            <Input
              aria-label="جست‌وجوی شماره قرارداد بیمه"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="شماره قرارداد"
            />
            <Button
              type="submit"
              disabled={searching || search.trim().length < 2}
            >
              جست‌وجو
            </Button>
          </form>
          {error && (
            <p role="alert" className={styles.error}>
              {error}
            </p>
          )}
          <div className={styles.countryList}>
            {candidates.map((c) => (
              <button
                key={c.intakeId + c.customerId}
                type="button"
                onClick={() => {
                  setAdding(false);
                  setTarget(c);
                }}
              >
                <span>{c.passengerName}</span>
                <span dir="ltr">{c.contractNumber}</span>
              </button>
            ))}
          </div>
          {!searching && search.length >= 2 && !candidates.length && (
            <p className={styles.muted}>
              نتیجه‌ای برای افزودن نمایش داده نشده است.
            </p>
          )}
        </DialogContent>
      </Dialog>
      <Dialog
        open={Boolean(target)}
        onOpenChange={(open) => {
          if (!open) setTarget(null);
        }}
      >
        <DialogContent>
          <DialogTitle>درخواست بیمه مسافر</DialogTitle>
          <DialogDescription>
            {target?.passengerName} · {target?.contractNumber}
          </DialogDescription>
          {target && (
            <InsuranceDraft
              key={
                'id' in target ? target.id : target.customerId + target.intakeId
              }
              target={target}
              saved={() => {
                setTarget(null);
                setLoading(true);
                setRevision((n) => n + 1);
                window.dispatchEvent(new Event('reservation-workflow-changed'));
              }}
            />
          )}
        </DialogContent>
      </Dialog>
      <Dialog
        open={cancellation !== null}
        onOpenChange={(open) => {
          if (!open) setCancellation(null);
        }}
      >
        <DialogContent>
          <DialogTitle>ابطال بیمه</DialogTitle>
          <DialogDescription>{cancellation?.policyNumber}</DialogDescription>
          {cancellation && (
            <InsuranceCancellation
              key={cancellation.id}
              policy={cancellation}
              saved={() => {
                setCancellation(null);
                setQuery((current) => ({ ...current, status: 'ALL' }));
                setFilter((current) => ({ ...current, status: 'ALL' }));
                setRevision((value) => value + 1);
                window.dispatchEvent(new Event('reservation-workflow-changed'));
              }}
            />
          )}
        </DialogContent>
      </Dialog>
      <Dialog
        open={history !== null}
        onOpenChange={(open) => {
          if (!open) setHistory(null);
        }}
      >
        <DialogContent>
          <DialogTitle>سوابق بیمه‌نامه</DialogTitle>
          <DialogDescription>نسخه‌های ثبت‌شده درخواست بیمه</DialogDescription>
          <ol className={styles.stack}>
            {history?.map((h) => (
              <li key={h.version}>
                نسخه {h.version} ·{' '}
                {h.action === 'DRAFT_SAVED'
                  ? 'ذخیره پیش‌نویس'
                  : h.action === 'PROVIDER_CONFIRMED' ||
                      h.action === 'SANDBOX_CONFIRMED'
                    ? 'تأیید صدور بیمه‌گر'
                    : h.action === 'STANDALONE_CREATED'
                      ? 'ثبت درخواست مستقل'
                      : h.action === 'CANCELLED'
                        ? 'ابطال بیمه'
                        : h.action === 'REISSUE_REQUESTED'
                          ? 'درخواست صدور مجدد'
                          : h.action}{' '}
                ·{' '}
                <span dir="ltr">
                  {h.createdAt.slice(0, 16).replace('T', ' ')}
                </span>
                {h.snapshot?.policyNumber && (
                  <p dir="ltr">{h.snapshot.policyNumber}</p>
                )}
                {h.snapshot?.reason && <p>{h.snapshot.reason}</p>}
                {h.snapshot?.confirmationReference && (
                  <p>{h.snapshot.confirmationReference}</p>
                )}
                {h.snapshot?.previousError && (
                  <p className={styles.error}>{h.snapshot.previousError}</p>
                )}
              </li>
            ))}
          </ol>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export function InsuranceCancellation({
  policy,
  saved,
}: {
  policy: InsurancePolicyRowV1;
  saved: () => void;
}) {
  const [reason, setReason] = useState('');
  const [confirmationReference, setConfirmationReference] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const ready = Boolean(
    reason.trim() && (policy.sandbox || confirmationReference.trim()),
  );
  return (
    <form
      className={styles.stack}
      onSubmit={async (event) => {
        event.preventDefault();
        if (!ready || busy) return;
        setBusy(true);
        setError('');
        try {
          await insuranceRequest('policies/' + policy.id + '/cancel', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({
              expectedVersion: policy.version,
              reason: reason.trim(),
              confirmationReference: confirmationReference.trim(),
            }),
          });
          saved();
        } catch (e) {
          setError(e instanceof Error ? e.message : 'ابطال بیمه انجام نشد.');
        } finally {
          setBusy(false);
        }
      }}
    >
      <p>
        {policy.sandbox
          ? 'ابطال این بیمه آزمایشی فقط در سامانه داخلی ثبت می‌شود.'
          : 'ابتدا ابطال را از بیمه‌گر تأیید بگیرید؛ این فرم تأیید ابطال را ثبت می‌کند.'}
      </p>
      <label>
        علت ابطال
        <Textarea
          required
          maxLength={500}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          disabled={busy}
        />
      </label>
      {!policy.sandbox && (
        <label>
          شماره تأیید ابطال از بیمه‌گر
          <Input
            required
            maxLength={200}
            value={confirmationReference}
            onChange={(e) => setConfirmationReference(e.target.value)}
            disabled={busy}
          />
        </label>
      )}
      {error && (
        <p role="alert" className={styles.error}>
          {error}
        </p>
      )}
      <Button type="submit" disabled={!ready || busy}>
        تأیید ابطال
      </Button>
    </form>
  );
}

export function InsuranceDraft({
  target,
  saved,
  initialPassenger,
}: {
  target: InsuranceCandidate | InsurancePolicyRowV1;
  saved: () => void;
  initialPassenger?: InsurancePassengerInputV1;
}) {
  const previous = 'version' in target ? target : null;
  const previousId = previous?.id;
  const [settings, setSettings] = useState<InsuranceSettingsResponse | null>(
    null,
  );
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [personLoading, setPersonLoading] = useState(
    Boolean(previous && !initialPassenger),
  );
  const [draft, setDraft] = useState<InsuranceDraftInputV1>({
    intakeId: target.intakeId ?? '',
    customerId: target.customerId ?? '',
    destinationCode: previous?.destinationCode ?? '',
    planCode: previous?.planCode ?? '',
    departureDate: target.departureDate ?? '',
    durationDays: target.durationDays ?? 7,
    notes: previous?.notes ?? '',
    expectedVersion: previous?.version ?? 0,
    ...(previous?.status === 'CANCELLED' ? { reissue: true } : {}),
    ...(initialPassenger ? { passenger: initialPassenger } : {}),
  });
  const [catalog, setCatalog] = useState<InsuranceProviderCatalog | null>(null);
  useEffect(() => {
    let active = true;
    Promise.all([
      insuranceRequest<InsuranceSettingsResponse>(
        'settings?' + new URLSearchParams({ branchId: target.branchId }),
      ),
      insuranceRequest<InsuranceProviderCatalog>(
        'issuance-catalog?' +
          new URLSearchParams({ branchId: target.branchId }),
      ),
    ])
      .then(([settings, catalog]) => {
        if (active) {
          setSettings(settings);
          setCatalog(catalog);
        }
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [target.branchId]);
  useEffect(() => {
    if (!previousId || initialPassenger) return;
    let active = true;
    insuranceRequest<{ data: InsurancePassengerInputV1 }>(
      'policies/' + previousId + '/passenger',
    )
      .then((r) => {
        if (active) setDraft((current) => ({ ...current, passenger: r.data }));
      })
      .catch((e) => {
        if (active) setError(e.message);
      })
      .finally(() => {
        if (active) setPersonLoading(false);
      });
    return () => {
      active = false;
    };
  }, [previousId, initialPassenger]);
  const country = settings?.config.countries.find(
    (c) => c.providerCountryCode === draft.destinationCode,
  );
  const durationValid = Boolean(
    catalog?.durations.some((d) => d.days === draft.durationDays),
  );
  async function save() {
    if (busy) return;
    if (!durationValid) {
      setError('مدت بیمه را از فهرست مجاز بیمه‌گر انتخاب کنید.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await insuranceRequest('draft', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          ...draft,
          passenger: draft.passenger
            ? Object.fromEntries(
                Object.entries(draft.passenger).map(([key, value]) => [
                  key,
                  typeof value === 'string' ? value.trim() : value,
                ]),
              )
            : undefined,
        }),
      });
      saved();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'ذخیره انجام نشد.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <form
      className={styles.stack}
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      {error && (
        <p role="alert" className={styles.error}>
          {error}
        </p>
      )}
      <InsuranceInputGuide />
      {previous?.status === 'CANCELLED' && (
        <p role="status">صدور مجدد از اتصال آزمایشی بیمه انجام می‌شود.</p>
      )}
      {previous &&
        (personLoading ? (
          <p>در حال دریافت اطلاعات بیمه‌شده…</p>
        ) : draft.passenger ? (
          <InsurancePassengerFields
            mobileRequired={false}
            value={draft.passenger}
            disabled={busy}
            onChange={(passenger) =>
              setDraft((current) => ({ ...current, passenger }))
            }
          />
        ) : (
          <p role="alert">
            اطلاعات بیمه‌شده دریافت نشد؛ پنجره را دوباره باز کنید.
          </p>
        ))}
      <div className={styles.fields}>
        <label>
          کشور
          <NativeSearchSelect
            required
            value={draft.destinationCode}
            disabled={busy}
            onChange={(e) =>
              setDraft({
                ...draft,
                destinationCode: e.target.value,
                planCode: '',
              })
            }
          >
            <option value="">انتخاب کشور</option>
            {settings?.config.countries
              .filter((c) => c.active)
              .map((c) => (
                <option key={c.countryId} value={c.providerCountryCode}>
                  {c.providerCountryName}
                </option>
              ))}
          </NativeSearchSelect>
        </label>
        <label>
          طرح بیمه
          <NativeSearchSelect
            required
            value={draft.planCode}
            disabled={busy}
            onChange={(e) => setDraft({ ...draft, planCode: e.target.value })}
          >
            <option value="">انتخاب طرح</option>
            {country?.plans.map((p) => (
              <option key={p.providerPlanCode} value={p.providerPlanCode}>
                {p.title}
              </option>
            ))}
          </NativeSearchSelect>
        </label>
        <label>
          تاریخ سفر
          <DatePicker
            value={draft.departureDate}
            onChange={(departureDate) => setDraft({ ...draft, departureDate })}
            disabled={busy}
          />
        </label>
        <label>
          مدت سفر (روز)
          <NativeSearchSelect
            required
            value={durationValid ? String(draft.durationDays) : ''}
            disabled={busy || !catalog}
            onChange={(e) =>
              setDraft({ ...draft, durationDays: Number(e.target.value) })
            }
          >
            <option value="">انتخاب مدت بیمه</option>
            {catalog?.durations.map((d) => (
              <option key={d.days} value={String(d.days)}>
                {d.title}
              </option>
            ))}
          </NativeSearchSelect>
        </label>
      </div>
      <label>
        یادداشت
        <Textarea
          maxLength={2000}
          value={draft.notes}
          disabled={busy}
          onChange={(e) => setDraft({ ...draft, notes: e.target.value })}
        />
      </label>
      <Button
        type="submit"
        disabled={
          busy ||
          personLoading ||
          Boolean(previous && !draft.passenger) ||
          !settings ||
          !durationValid ||
          !draft.departureDate ||
          !draft.planCode
        }
      >
        {previous?.status === 'CANCELLED'
          ? 'ذخیره و صدور مجدد آزمایشی'
          : previous?.automatic
            ? 'ذخیره اصلاحات و تلاش مجدد صدور'
            : 'ذخیره پیش‌نویس'}
      </Button>
    </form>
  );
}
