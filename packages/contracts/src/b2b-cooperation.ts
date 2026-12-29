/** Shared across issuers. All monetary values in this API are decimal strings in IRR. */
export const agencyGrades = ['NORMAL', 'SILVER', 'GOLD', 'CUSTOM'] as const;
export type AgencyGrade = (typeof agencyGrades)[number];
export const commissionBands = [
  'adult',
  'childWithBed',
  'childNoBed',
  'infant',
] as const;
export type CommissionBand = (typeof commissionBands)[number];
export type AgencyAmounts = Record<CommissionBand, string>;
export const zeroAgencyAmounts = (): AgencyAmounts => ({
  adult: '0',
  childWithBed: '0',
  childNoBed: '0',
  infant: '0',
});
export const agencyGradeLabels: Record<AgencyGrade, string> = {
  NORMAL: 'عادی',
  SILVER: 'نقره‌ای',
  GOLD: 'طلایی',
  CUSTOM: 'اختصاصی',
};
export const commissionBandLabels: Record<CommissionBand, string> = {
  adult: 'بزرگسال',
  childWithBed: 'کودک با تخت',
  childNoBed: 'کودک بدون تخت',
  infant: 'نوزاد',
};
export interface AgencyRule extends AgencyAmounts {
  id: string;
  grade: Exclude<AgencyGrade, 'NORMAL'>;
  organizationId: string | null;
  validFrom: string | null;
  validTo: string | null;
  departureFrom: string | null;
  departureTo: string | null;
  destinationId: string | null;
  tourId: string | null;
  enabled: boolean;
  version: number;
}
export interface AgencyCooperation {
  organizationId: string;
  grade: AgencyGrade;
  companyIds: string[];
  usernameBase: string | null;
  version: number;
  accountCount: number;
}
export interface AgencyCompany {
  id: string;
  code: string;
  persianName: string;
}
export const agencySignRoles = ['MANAGER', 'SALES', 'FINANCE'] as const;
export type AgencySignRole = (typeof agencySignRoles)[number];
export interface AgencySign {
  id: string;
  username: string;
  mobile: string;
  fullName: string;
  role: AgencySignRole;
  active: boolean;
  activated: boolean;
  version: number;
}
export interface AgencyRequestItem {
  id: string;
  kind: 'JOIN' | 'STAFF';
  site: string;
  organizationId: string | null;
  agencyName: string;
  fullName: string;
  mobile: string;
  requestedRole: AgencySignRole;
  note: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  createdAt: string;
}
export interface AgencyWalletView {
  companyId: string;
  onlineIn: string;
  manualIn: string;
  onlineBalance: string;
  manualBalance: string;
  spent: string;
  balance: string;
  version: number;
}
export interface AgencyDirectoryPage {
  agencies: AgencyCooperation[];
  companies: AgencyCompany[];
  pending: number;
}
export interface AgencyCommissionLine {
  passengerIndex: number;
  band: CommissionBand;
  base: string;
  extra: string;
}
export interface AgencyCommissionSnapshot {
  version: 1;
  organizationId: string;
  currencyCode: 'IRR';
  total: string;
  lines: AgencyCommissionLine[];
}

export function parseAgencyRials(value: unknown): bigint {
  if (typeof value !== 'string' || !/^(?:0|[1-9]\d{0,19})$/.test(value))
    throw new Error('مبلغ را به ریال و بدون اعشار وارد کنید.');
  return BigInt(value);
}

export function asAgencyToman(value: string) {
  const amount = parseAgencyRials(value);
  return (
    (amount / 10n).toLocaleString('fa-IR') +
    (amount % 10n ? '٫' + (amount % 10n).toLocaleString('fa-IR') : '') +
    ' تومان'
  );
}

export interface AgencyRateContext {
  grade: AgencyGrade;
  organizationId: string;
  soldOn: string;
  departure: string;
  destinationId?: string | undefined;
  tourId?: string | undefined;
}

/** One matching addition only, in order of specificity. Never stack overlapping offers. */
export function agencyRateFor(
  rules: readonly AgencyRule[],
  context: AgencyRateContext,
) {
  const within = (value: string, start: string | null, end: string | null) =>
    (!start || start <= value) && (!end || end >= value);
  const scope = (r: AgencyRule) =>
    (r.tourId ? 8 : 0) +
    (r.destinationId ? 4 : 0) +
    (r.departureFrom || r.departureTo ? 2 : 0) +
    (r.validFrom || r.validTo ? 1 : 0);
  return rules
    .filter(
      (r) =>
        r.enabled &&
        r.grade === context.grade &&
        r.organizationId ===
          (r.grade === 'CUSTOM' ? context.organizationId : null) &&
        (!r.tourId || r.tourId === context.tourId) &&
        (!r.destinationId || r.destinationId === context.destinationId) &&
        within(context.soldOn, r.validFrom, r.validTo) &&
        within(context.departure, r.departureFrom, r.departureTo),
    )
    .sort(
      (a, b) =>
        scope(b) - scope(a) ||
        (b.departureFrom ?? '').localeCompare(a.departureFrom ?? '') ||
        (b.validFrom ?? '').localeCompare(a.validFrom ?? '') ||
        (a.departureTo ?? '9999').localeCompare(b.departureTo ?? '9999') ||
        (a.validTo ?? '9999').localeCompare(b.validTo ?? '9999') ||
        a.id.localeCompare(b.id),
    )[0];
}

export type PricedCommissionPassenger = {
  passengerIndex: number;
  band: CommissionBand;
  priced: boolean;
  base: string;
};

export function agencyCommissionFor(
  organizationId: string,
  passengers: readonly PricedCommissionPassenger[],
  rates: AgencyAmounts = zeroAgencyAmounts(),
): AgencyCommissionSnapshot {
  const seen = new Set<number>();
  const lines: AgencyCommissionLine[] = [];
  let total = 0n;
  for (const p of passengers) {
    if (!p.priced || !parseAgencyRials(p.base)) continue;
    if (
      !Number.isSafeInteger(p.passengerIndex) ||
      p.passengerIndex < 0 ||
      !commissionBands.includes(p.band)
    )
      throw new Error('ردیف مسافر معتبر نیست.');
    if (seen.has(p.passengerIndex)) {
      if (
        lines.some(
          (l) =>
            l.passengerIndex === p.passengerIndex &&
            (l.band !== p.band || l.base !== p.base),
        )
      )
        throw new Error('برای یک مسافر دو مبنای متفاوت ثبت شده است.');
      continue;
    }
    const extra = rates[p.band];
    total += parseAgencyRials(p.base) + parseAgencyRials(extra);
    lines.push({
      passengerIndex: p.passengerIndex,
      band: p.band,
      base: p.base,
      extra,
    });
    seen.add(p.passengerIndex);
  }
  return {
    version: 1,
    organizationId,
    currencyCode: 'IRR',
    lines,
    total: total.toString(),
  };
}

export function agencyPackageBase(row?: {
  kind: string;
  mode: string;
  amount: string;
  currencyCode: string;
  agencyBase?: Partial<AgencyAmounts>;
}): AgencyAmounts {
  if (row?.kind !== 'commission') return zeroAgencyAmounts();
  const adult =
    row.agencyBase?.adult ??
    (row.mode === 'fixed' && row.currencyCode === 'IRR'
      ? row.amount.replace(/\.0+$/, '') || '0'
      : '0');
  return {
    adult,
    childWithBed: row.agencyBase?.childWithBed ?? adult,
    childNoBed: row.agencyBase?.childNoBed ?? '0',
    infant: row.agencyBase?.infant ?? '0',
  };
}
