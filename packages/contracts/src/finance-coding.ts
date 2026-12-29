export const financeCodingProfiles = [
  {
    prefix: '2',
    typeCode: 'FIN-CODING-001-2',
    title: 'پرسنل',
    firstCode: '20000001',
  },
  {
    prefix: '3',
    typeCode: 'FIN-CODING-001-3',
    title: 'مشتریان حقوقی',
    firstCode: '30000001',
  },
  {
    prefix: '4',
    typeCode: 'FIN-CODING-001-4',
    title: 'مشتریان حقیقی',
    firstCode: '40000001',
  },
  {
    prefix: '5',
    typeCode: 'FIN-CODING-001-5',
    title: 'حساب‌های بانکی',
    firstCode: '5000001',
  },
] as const;

export const financeCodingWidth = 8;
export const financeCodingCapacity = 9_999_999n;
export type FinanceCodingProfile = (typeof financeCodingProfiles)[number];

export function allowsManualFinanceCode(profile: FinanceCodingProfile) {
  return (
    profile.prefix === '2' || profile.prefix === '3' || profile.prefix === '4'
  );
}

export function financeCodingProfile(typeCode: unknown) {
  return financeCodingProfiles.find((profile) => profile.typeCode === typeCode);
}

export function financeCodingProfileForValue(value: string) {
  const profile = financeCodingProfiles.find(
    (item) => item.prefix === value[0],
  );
  return profile &&
    value.length === profile.firstCode.length &&
    /^\d+$/.test(value) &&
    value >= profile.firstCode
    ? profile
    : undefined;
}
