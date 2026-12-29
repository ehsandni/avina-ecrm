'use client';
import { useState } from 'react';
import {
  agencyGrades,
  agencyGradeLabels,
  type AgencyCompany,
  type AgencyCooperation,
  type IamPermissionCode,
} from '@nora/contracts';
import { Building2, KeyRound, Wallet, Settings2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/form-controls';
import { type AgencySalesClient } from '../api/agency-sales';
import { AgencyCredit } from './agency-credit';
import { AgencyAccounts } from './agency-accounts';
import { AgencyRateSettings } from './agency-rate-settings';
import {
  AgencyOverlay,
  GradeBadge,
  SalesError,
  useAgencyAction,
  type AgencyPanel,
} from './agency-sales-ui';

export function AgencySalesPanel({
  initial,
  name,
  client,
  companies,
  permissions,
  close,
  saved,
  initialTab,
}: {
  initial: AgencyCooperation;
  name: string;
  client: AgencySalesClient;
  companies: AgencyCompany[];
  permissions: readonly IamPermissionCode[];
  close: () => void;
  saved: () => void;
  initialTab: AgencyPanel;
}) {
  // Only an unsaved profile gets the defaults. An empty saved list revokes all access.
  const [row, setRow] = useState(() =>
      initial.version === 0
        ? { ...initial, companyIds: companies.map(({ id }) => id) }
        : initial,
    ),
    [draft, setDraft] = useState(row),
    [tab, setTab] = useState(initialTab);
  const [notice, setNotice] = useState('');
  const { run, busy, error } = useAgencyAction();
  const manage = permissions.includes('b2b.agency.manage');
  const rates =
    permissions.includes('b2b.rate.manage') ||
    permissions.includes('b2b.rate.read');
  const credit =
    permissions.includes('b2b.credit.read') ||
    permissions.includes('b2b.credit.manage');
  const dirty = JSON.stringify(row) !== JSON.stringify(draft);
  const changed = async () => {
    saved();
    const fresh = (await client.directory([row.organizationId])).agencies[0];
    if (fresh) {
      setRow(fresh);
      setDraft(fresh);
    }
  };
  const save = () =>
    run(async () => {
      const value = await client.save(draft);
      setRow(value);
      setDraft(value);
      saved();
      setNotice('تنظیمات آژانس ذخیره شد.');
      if (value.grade === 'CUSTOM' && rates) setTab('custom');
    });
  return (
    <AgencyOverlay
      close={close}
      busy={busy}
      title={name}
      description="مدیریت فروش آژانس، شرکت‌های مجاز و دسترسی سایت"
    >
      <nav
        className="flex flex-wrap gap-1 border-b pb-2 max-sm:[&_button]:flex-1 max-sm:[&_button]:px-2 max-sm:[&_button]:text-xs max-sm:[&_svg]:hidden"
        aria-label="فروش آژانس"
      >
        {(
          [
            ['profile', 'گرید و شرکت‌ها', Building2, true],
            [
              'custom',
              'کمیسیون اختصاصی',
              Settings2,
              row.grade === 'CUSTOM' && rates,
            ],
            ['signs', 'ساین‌ها', KeyRound, manage],
            ['wallet', 'کیف پول', Wallet, credit],
          ] as const
        ).map(
          ([key, title, Icon, show]) =>
            show && (
              <Button
                size="sm"
                type="button"
                key={key}
                variant={tab === key ? 'primary' : 'outline'}
                aria-pressed={tab === key}
                disabled={busy || dirty}
                onClick={() => {
                  setNotice('');
                  setTab(key);
                }}
              >
                <Icon className="size-4" />
                {title}
              </Button>
            ),
        )}
      </nav>
      {notice && (
        <p role="status" className="text-sm text-emerald-700">
          {notice}
        </p>
      )}
      {tab === 'profile' && (
        <div className="grid gap-4">
          <fieldset disabled={!manage || busy} className="grid gap-3">
            <legend className="mb-2 text-sm font-bold">
              سطح همکاری در همه شرکت‌ها
            </legend>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {agencyGrades.map((grade) => (
                <label
                  key={grade}
                  className={`flex cursor-pointer items-center justify-center gap-2 rounded-xl border p-2 ${draft.grade === grade ? 'border-primary bg-primary/5 ring-1 ring-primary' : ''}`}
                >
                  <input
                    name="agency-grade"
                    type="radio"
                    aria-label={agencyGradeLabels[grade]}
                    checked={draft.grade === grade}
                    onChange={() => setDraft({ ...draft, grade })}
                  />
                  <GradeBadge grade={grade} />
                </label>
              ))}
            </div>
            {draft.grade === 'CUSTOM' && (
              <p className="text-sm text-muted-foreground">
                مبلغ هر رده را پس از ذخیره، در کمیسیون اختصاصی همین آژانس وارد
                کنید.
              </p>
            )}
          </fieldset>
          <fieldset disabled={!manage || busy}>
            <legend className="mb-2 text-sm font-bold">شرکت‌های مجاز</legend>
            <div className="grid grid-cols-2 gap-2">
              {companies.map((company) => (
                <label
                  key={company.id}
                  className="flex min-h-11 items-center gap-2 rounded-lg border p-2 text-sm sm:p-3"
                >
                  <input
                    type="checkbox"
                    checked={draft.companyIds.includes(company.id)}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        companyIds: e.target.checked
                          ? [...draft.companyIds, company.id]
                          : draft.companyIds.filter((id) => id !== company.id),
                      })
                    }
                  />
                  {company.persianName}
                </label>
              ))}
            </div>
          </fieldset>
          <label className="grid gap-1 text-sm font-bold">
            نام پایه ساین
            <Input
              dir="ltr"
              maxLength={40}
              disabled={!manage || busy || row.accountCount > 0}
              value={draft.usernameBase ?? ''}
              placeholder="parvaz"
              autoComplete="off"
              onChange={(e) =>
                setDraft({
                  ...draft,
                  usernameBase: e.target.value.toLowerCase().trim() || null,
                })
              }
            />
            <span className="text-xs font-normal leading-6 text-muted-foreground">
              با حروف لاتین وارد کنید. اولین ساین مدیر است. نام پایه پس از صدور
              ثابت می‌ماند.
            </span>
            <span className="flex flex-wrap gap-2">
              {[0, 1, 2].map((n) => (
                <bdi key={n} className="rounded-md bg-muted px-2 py-1 text-xs">
                  {draft.usernameBase || 'parvaz'}
                  {n}
                </bdi>
              ))}
            </span>
          </label>
          <SalesError message={error} />
          <div className="flex flex-wrap items-center justify-end gap-2 border-t pt-3">
            <Button
              variant="outline"
              type="button"
              disabled={busy}
              onClick={close}
            >
              بستن
            </Button>
            {manage && (
              <Button
                type="button"
                disabled={busy || (!dirty && row.version !== 0)}
                onClick={() => void save()}
              >
                ذخیره تغییرات
              </Button>
            )}
          </div>
        </div>
      )}
      {tab === 'custom' && row.grade === 'CUSTOM' && rates && (
        <AgencyRateSettings
          organizationId={row.organizationId}
          client={client}
          canEdit={permissions.includes('b2b.rate.manage')}
        />
      )}
      {tab === 'signs' &&
        manage &&
        (!row.usernameBase || !row.companyIds.length ? (
          <p className="rounded-lg border p-4 text-sm">
            برای صدور ساین، نام پایه و شرکت‌های مجاز را در بخش گرید و شرکت‌ها
            ذخیره کنید.
          </p>
        ) : (
          <AgencyAccounts
            client={client}
            id={row.organizationId}
            changed={() => {
              void changed().catch(() =>
                setNotice('برای مشاهده تغییرات، فهرست را تازه‌سازی کنید.'),
              );
            }}
          />
        ))}
      {tab === 'wallet' && credit && (
        <AgencyCredit
          client={client}
          manage={permissions.includes('b2b.credit.manage')}
          id={row.organizationId}
          companies={companies}
        />
      )}
    </AgencyOverlay>
  );
}
