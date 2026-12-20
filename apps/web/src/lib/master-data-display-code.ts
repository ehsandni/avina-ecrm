import type { MasterDataRecord } from '@nora/contracts';

/** Display only: keep the legacy code in API write/import payloads. */
export function masterDataDisplayCode(record: MasterDataRecord): string {
  if (
    typeof record.attributes.agencyCode === 'string' &&
    /^3\d{7}$/.test(record.attributes.agencyCode)
  )
    return record.attributes.agencyCode;
  if (
    record.attributes.agencyCode === null &&
    String(record.attributes.roleCodes).split(',').includes('AGENCY')
  )
    return '—';
  const code = record.attributes.accountingCode;
  return typeof code === 'string' && /^3\d{6}$/.test(code) ? code : record.code;
}
