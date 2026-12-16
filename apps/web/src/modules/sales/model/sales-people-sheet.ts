import {
  usesRoomDrivenGuests,
  roomDrivenFlightParty,
} from './contract-guest-stays';
import { tehranToday } from '@/lib/passport-dates';
import type {
  CustomerDetail,
  CustomerMutationRequest,
  SalesBuyerContactV1,
} from '@nora/contracts';
import {
  salesPeopleApi as customersApi,
  CustomersApiError,
  isValidIranianNationalId,
  normalizeNationalId,
  type EntryField,
} from '@/modules/customers/public/entry';
import {
  salesDirections,
  salesPassengerCompositionMatches,
  salesPassengerCounts,
  salesRequiresPassportIdentity,
  salesTravelDate,
  type SalesFormState,
} from './sales-form';

export type PeopleValues = Record<EntryField, string> & {
  acquaintanceMethodId?: string;
};
export interface PeopleRow {
  values: PeopleValues;
  person?: { id: string; displayName: string };
  reviewRequired?: boolean;
  pendingNationalId?: string;
  pendingRegistration?: { key: string; input: CustomerMutationRequest };
  previousRegistrationRetained?: boolean;
  replacedPersonId?: string;
  profile?: CustomerDetail;
  savedPassportNumber?: string;
  savedValues?: PeopleValues;
}
export interface SalesPeopleDraft {
  mode: 'person' | 'first-passenger' | 'organization';
  separateCustomer?: boolean;
  buyerContact?: SalesBuyerContactV1;
  /** Chosen once for this contract, then saved on every person created/updated from it. */
  acquaintanceMethodId?: string;
  rows: Record<string, PeopleRow>;
  displacedFirst?: PeopleRow;
  previousSeparateCustomer?: PeopleRow;
  organization: {
    id: string;
    displayName: string;
    organizationId: string | null;
  } | null;
}
export const emptyPeopleValues = (): PeopleValues => ({
  firstName: '',
  lastName: '',
  nationalId: '',
  birthDate: '',
  passportNumber: '',
  passportExpiryDate: '',
  passportFirstName: '',
  passportLastName: '',
  gender: '',
  nationalityCode: 'IRN',
  passportIssuingCountryCode: 'IRN',
  birthCountryCode: 'IRN',
  phone: '',
  email: '',
  acquaintanceMethodId: '',
});
export function initialSalesPeopleDraft(
  state: SalesFormState,
): SalesPeopleDraft {
  const rows: Record<string, PeopleRow> = {};
  state.passengers.forEach((person, index) => {
    rows[passengerSlotKeys(state)[index] ?? 'p' + index] = {
      person: { id: person.customerId, displayName: person.displayName },
      values: {
        ...emptyPeopleValues(),
        firstName: person.displayName,
        birthDate: person.birthDate,
      },
    };
  });
  if (state.customerId && state.customerKind !== 'organization')
    rows.primary = {
      person: { id: state.customerId, displayName: state.customerName },
      values: { ...emptyPeopleValues(), firstName: state.customerName },
    };
  return normalizeSalesPeopleDraft({
    mode:
      state.customerKind === 'organization'
        ? 'organization'
        : state.legacyContract ||
            (state.firstPassengerIsCustomer === false && state.buyerContact)
          ? 'person'
          : 'first-passenger',
    rows,
    separateCustomer:
      (state.legacyContract ||
        (state.firstPassengerIsCustomer === false &&
          Boolean(state.buyerContact))) &&
      state.customerKind !== 'organization',
    ...(state.buyerContact ? { buyerContact: state.buyerContact } : {}),
    organization:
      state.customerKind === 'organization' && state.customerId
        ? {
            id: state.customerId,
            displayName: state.customerName,
            organizationId: state.customerOrganizationId ?? null,
          }
        : null,
  });
}
export function normalizeSalesPeopleDraft(
  draft: SalesPeopleDraft,
): SalesPeopleDraft {
  if (
    draft.mode === 'organization' ||
    (draft.mode === 'person' && draft.separateCustomer)
  )
    return draft;
  const first = draft.rows.p0;
  const hasFirst =
    first && (first.person || Object.values(first.values).some(Boolean));
  const payer = hasFirst ? first : (draft.rows.primary ?? first);
  return {
    ...draft,
    mode: 'first-passenger',
    ...(draft.rows.primary && draft.rows.primary !== payer
      ? { previousSeparateCustomer: draft.rows.primary }
      : {}),
    rows: { ...draft.rows, ...(payer ? { p0: payer, primary: payer } : {}) },
  };
}
export const passengerSlotKeys = (state: SalesFormState) =>
  state.legacyContract
    ? []
    : [
        ...Array.from(
          {
            length:
              salesPassengerCounts(state).total -
              (usesRoomDrivenGuests(state)
                ? (state.flightOnlyPassengers?.length ?? 0)
                : 0),
          },
          (_, index) => 'p' + index,
        ),
        ...(usesRoomDrivenGuests(state)
          ? (state.flightOnlyPassengers ?? []).map((p) => p.key)
          : []),
      ];

export function bookedSlotCategory(
  state: SalesFormState,
  key: string,
): 'ADT' | 'CHD' | 'INF' {
  const extra = state.flightOnlyPassengers?.find((p) => p.key === key);
  if (extra) return extra.age < 2 ? 'INF' : extra.age < 12 ? 'CHD' : 'ADT';
  const counts = usesRoomDrivenGuests(state)
    ? roomDrivenFlightParty(state.hotel.rooms, {
        adults: 0,
        childAges: [],
        infantAges: [],
      }).passengerComposition
    : salesPassengerCounts(state);
  const index = passengerSlotKeys(state).indexOf(key);
  return index < counts.adults
    ? 'ADT'
    : index < counts.adults + counts.children
      ? 'CHD'
      : 'INF';
}
/** Preserve the explicitly booked child slot even when DOB is optional. */
export function bookedSlotChildBand(state: SalesFormState, key: string) {
  if (bookedSlotCategory(state, key) !== 'CHD') return undefined;
  const extra = state.flightOnlyPassengers?.find((p) => p.key === key);
  const party = usesRoomDrivenGuests(state)
    ? roomDrivenFlightParty(state.hotel.rooms, {
        adults: 0,
        childAges: [],
        infantAges: [],
      })
    : {
        passengerComposition: salesPassengerCounts(state),
        childAges: state.childAges ?? [],
      };
  const index =
    passengerSlotKeys(state).indexOf(key) - party.passengerComposition.adults;
  const age = extra?.age ?? party.childAges[index];
  return typeof age === 'number' && age >= 2 && age < 12
    ? age < 6
      ? ('AGE_2_6' as const)
      : ('AGE_6_12' as const)
    : undefined;
}
export const peopleRow = (draft: SalesPeopleDraft, key: string): PeopleRow =>
  draft.rows[key] ?? { values: emptyPeopleValues() };
export function selectedPeopleRow(person: CustomerDetail): PeopleRow {
  const contact = (type: 'phone' | 'email') => {
    const items = person.contacts?.filter((c) => c.type === type) ?? [];
    const item = items.find((c) => c.isPrimary) ?? items[0];
    return item?.value ?? item?.maskedValue ?? '';
  };
  const values: PeopleValues = {
    ...emptyPeopleValues(),
    firstName: person.firstName ?? person.displayName,
    lastName: person.lastName ?? '',
    birthDate: person.birthDateMasked
      ? ''
      : (person.birthDate?.slice(0, 10) ?? ''),
    nationalId: person.nationalId ?? person.maskedNationalId ?? '',
    passportNumber: person.passportNumber ?? person.maskedPassportNumber ?? '',
    passportExpiryDate: person.passportExpiryDate ?? '',
    passportFirstName: person.passportFirstName ?? '',
    passportLastName: person.passportLastName ?? '',
    gender: person.gender ?? '',
    nationalityCode: person.nationalityCode ?? '',
    passportIssuingCountryCode: person.passportIssuingCountryCode ?? '',
    birthCountryCode: person.birthCountryCode ?? '',
    phone: contact('phone'),
    email: contact('email'),
    acquaintanceMethodId: person.acquaintanceMethodId ?? '',
  };
  return {
    person: { id: person.id, displayName: person.displayName },
    profile: person,
    savedPassportNumber:
      person.passportNumber ?? person.maskedPassportNumber ?? '',
    values,
    savedValues: { ...values },
  };
}
export function existingPeopleBaseline(row: PeopleRow): PeopleValues {
  return (
    row.savedValues ??
    (row.profile ? selectedPeopleRow(row.profile).values : row.values)
  );
}
export function selectedBuyerContact(
  profile: CustomerDetail,
): SalesBuyerContactV1 {
  const phone = selectedPeopleRow(profile).values.phone;
  return {
    name: profile.displayName,
    phone: phone.includes('*') ? '' : phone,
    address:
      profile.addresses?.find((address) => address.isPrimary)?.label ?? '',
    postalCode: '',
    landline:
      profile.contacts?.find(
        (contact) =>
          contact.type === 'phone' &&
          contact.value &&
          !contact.value.includes('*') &&
          !/^(\+98|0)?9/.test(contact.value),
      )?.value ?? '',
  };
}
export function refreshPeopleRow(
  row: PeopleRow,
  profile: CustomerDetail,
): PeopleRow {
  const next = selectedPeopleRow(profile);
  if (row.replacedPersonId) next.replacedPersonId = row.replacedPersonId;
  if (row.previousRegistrationRetained)
    next.previousRegistrationRetained = true;
  const baseline = existingPeopleBaseline(row);
  for (const field of Object.keys(row.values) as (keyof PeopleValues)[]) {
    if (row.values[field] !== baseline[field])
      next.values[field] = row.values[field] ?? '';
  }
  return next;
}
function validateExistingPerson(row: PeopleRow, passportIdentity: boolean) {
  if (!row.profile) return;
  const baseline = existingPeopleBaseline(row),
    values = row.values;
  if (
    !passportIdentity &&
    (!values.firstName.trim() || !values.lastName.trim())
  )
    throw new Error('نام و نام خانوادگی پرونده موجود را کامل کنید.');
  if (
    passportIdentity &&
    (!values.passportFirstName.trim() || !values.passportLastName.trim())
  )
    throw new Error('نام و نام خانوادگی لاتین پاسپورت را کامل کنید.');
  if (baseline.birthDate && !values.birthDate)
    throw new Error('برای اصلاح تاریخ تولد، تاریخ جدید را وارد کنید.');
  if (values.nationalId !== baseline.nationalId) {
    const id = normalizeNationalId(values.nationalId);
    if (!/^\d{10}$/.test(id) || !isValidIranianNationalId(id))
      throw new Error('برای اصلاح کد ملی، مقدار معتبر ۱۰رقمی وارد کنید.');
  }
  if (
    values.phone !== baseline.phone &&
    !/^\+?[0-9]{10,15}$/.test(values.phone.trim())
  )
    throw new Error(
      'شماره تلفن جدید معتبر وارد کنید؛ حذف تماس از بخش مشتریان انجام می‌شود.',
    );
  if (
    values.email !== baseline.email &&
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email.trim())
  )
    throw new Error(
      'ایمیل جدید معتبر وارد کنید؛ حذف تماس از بخش مشتریان انجام می‌شود.',
    );
}
export function linkCustomerAsFirst(
  draft: SalesPeopleDraft,
  linked: boolean,
): SalesPeopleDraft {
  if (linked) {
    if (draft.mode === 'organization')
      throw new Error('مشتری حقوقی نمی‌تواند مسافر باشد.');
    if (draft.mode === 'first-passenger') return draft;
    return {
      ...draft,
      mode: 'first-passenger',
      separateCustomer: false,
      displacedFirst: peopleRow(draft, 'p0'),
      rows: { ...draft.rows, p0: peopleRow(draft, 'primary') },
    };
  }
  return {
    ...draft,
    mode: 'person',
    separateCustomer: true,
    rows: {
      ...draft.rows,
      primary: peopleRow(draft, 'p0'),
      p0: draft.displacedFirst ?? { values: emptyPeopleValues() },
    },
  };
}
export function editPeopleRow(
  draft: SalesPeopleDraft,
  key: string,
  row: PeopleRow,
): SalesPeopleDraft {
  const rows = { ...draft.rows, [key]: row };
  if (draft.mode === 'first-passenger' && (key === 'primary' || key === 'p0')) {
    rows.primary = row;
    rows.p0 = row;
  }
  return { ...draft, rows };
}

export function setSalesPeopleAcquaintanceMethod(
  draft: SalesPeopleDraft,
  acquaintanceMethodId: string,
): SalesPeopleDraft {
  const rows = Object.fromEntries(
    Object.entries(draft.rows).map(([key, row]) => [
      key,
      {
        ...row,
        values: { ...row.values, acquaintanceMethodId },
      },
    ]),
  ) as Record<string, PeopleRow>;
  return { ...draft, acquaintanceMethodId, rows };
}
function peopleRowLabel(key: string) {
  return key === 'primary' ? 'مشتری اصلی' : `مسافر ${Number(key.slice(1)) + 1}`;
}

function validatePassport(row: PeopleRow) {
  const expiry = row.values.passportExpiryDate;
  if (
    expiry &&
    (!/^\d{4}-\d{2}-\d{2}$/.test(expiry) ||
      Number.isNaN(Date.parse(expiry)) ||
      new Date(expiry).toISOString().slice(0, 10) !== expiry)
  )
    throw new Error('تاریخ انقضای پاسپورت معتبر نیست.');
  if (expiry && expiry < tehranToday())
    throw new Error('تاریخ انقضای پاسپورت نباید گذشته باشد.');
  const number = row.values.passportNumber.trim();
  if (row.person && row.savedPassportNumber && !number)
    throw new Error(
      'برای تغییر پاسپورت، شماره جدید را وارد کنید؛ حذف مدرک از این فرم انجام نمی‌شود.',
    );
  if (
    number &&
    number !== row.profile?.maskedPassportNumber &&
    !/^[A-Z0-9-]{4,24}$/i.test(number)
  )
    throw new Error('شماره پاسپورت معتبر نیست.');
}
export function peopleCreateInput(
  row: PeopleRow,
  customer: boolean,
  passenger: boolean,
  passportIdentity = false,
): CustomerMutationRequest {
  validatePassport(row);
  const v = row.values;
  if (!passportIdentity && (!v.firstName.trim() || !v.lastName.trim()))
    throw new Error('نام و نام خانوادگی را کامل کنید.');
  if (
    passportIdentity &&
    (!/^[A-Za-z][A-Za-z '-]*$/.test(v.passportFirstName.trim()) ||
      !/^[A-Za-z][A-Za-z '-]*$/.test(v.passportLastName.trim()))
  )
    throw new Error('نام و نام خانوادگی لاتین پاسپورت را کامل کنید.');
  const nationalId = normalizeNationalId(v.nationalId);
  if (
    nationalId &&
    (!/^\d{10}$/.test(nationalId) || !isValidIranianNationalId(nationalId))
  )
    throw new Error('کد ملی معتبر ۱۰رقمی وارد کنید.');
  const passportNumber = v.passportNumber
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '');
  if (passportNumber && !/^[A-Z0-9-]{4,24}$/.test(passportNumber))
    throw new Error('شماره پاسپورت معتبر نیست.');
  if (v.phone.trim() && !/^\+?[0-9]{10,15}$/.test(v.phone.trim()))
    throw new Error('شماره تلفن معتبر وارد کنید.');
  if (v.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.email.trim()))
    throw new Error('ایمیل معتبر وارد کنید.');
  return {
    kind: 'person',
    firstName: passportIdentity
      ? v.passportFirstName.trim().toUpperCase()
      : v.firstName.trim(),
    lastName: passportIdentity
      ? v.passportLastName.trim().toUpperCase()
      : v.lastName.trim(),
    displayName: passportIdentity
      ? `${v.passportFirstName.trim().toUpperCase()} ${v.passportLastName.trim().toUpperCase()}`
      : `${v.firstName.trim()} ${v.lastName.trim()}`,
    ...(nationalId ? { nationalId } : {}),
    ...(v.acquaintanceMethodId
      ? { acquaintanceMethodId: v.acquaintanceMethodId }
      : {}),
    roles: customer
      ? passenger
        ? ['customer', 'passenger']
        : ['customer']
      : ['passenger'],
    ...(v.birthDate ? { birthDate: v.birthDate } : {}),
    ...(passportNumber ? { passportNumber } : {}),
    ...(v.passportExpiryDate
      ? { passportExpiryDate: v.passportExpiryDate }
      : {}),
    ...(passportIdentity || (passenger && v.passportFirstName.trim())
      ? {
          passportFirstName: v.passportFirstName.trim().toUpperCase(),
          passportLastName: v.passportLastName.trim().toUpperCase(),
          gender: v.gender as 'M' | 'F',
          nationalityCode: v.nationalityCode.trim().toUpperCase(),
          passportIssuingCountryCode: v.passportIssuingCountryCode
            .trim()
            .toUpperCase(),
          birthCountryCode: v.birthCountryCode.trim().toUpperCase(),
        }
      : {}),
    ...(v.gender ? { gender: v.gender as 'M' | 'F' } : {}),
  };
}
export function adultBirthDateLimit(state: SalesFormState, key: string) {
  if (key === 'primary' || bookedSlotCategory(state, key) !== 'ADT')
    return undefined;
  const reference = salesTravelDate(state) || tehranToday();
  const year = Number(reference.slice(0, 4)) - 12;
  const monthDay = reference.slice(5, 10);
  const limit = year + '-' + monthDay;
  // February 29 has no counterpart in a non-leap birth year.
  return monthDay === '02-29' &&
    new Date(limit + 'T00:00:00Z').getUTCMonth() !== 1
    ? year + '-02-28'
    : limit;
}

export function validateSalesPeopleDraft(
  state: SalesFormState,
  draft: SalesPeopleDraft,
) {
  const keys = passengerSlotKeys(state);
  if (!state.legacyContract && !keys.length)
    throw new Error('تعداد مسافران را در مرحله اول مشخص کنید.');
  if (draft.buyerContact) {
    const buyer = draft.buyerContact;
    if (
      buyer.name.length > 200 ||
      (buyer.phone.trim() !== '' &&
        !/^\+?[0-9]{10,15}$/.test(buyer.phone.trim())) ||
      buyer.address.length > 1000 ||
      (buyer.postalCode.trim() !== '' &&
        !/^[0-9]{10}$/.test(buyer.postalCode.trim())) ||
      (buyer.landline !== undefined &&
        buyer.landline.trim() !== '' &&
        !/^\+?[0-9]+$/.test(buyer.landline.trim()))
    )
      throw new Error(
        'اطلاعات واردشده مشتری معتبر نیست؛ شماره تماس، آدرس، تلفن ثابت و کد پستی اختیاری‌اند؛ کد پستی در صورت ورود باید ۱۰ رقم باشد.',
      );
  }
  if (draft.mode === 'organization' && !draft.organization)
    throw new Error('مشتری حقوقی / آژانس را انتخاب کنید.');
  const peopleKeys = [...(draft.mode === 'person' ? ['primary'] : []), ...keys];
  const today = tehranToday();
  const birthErrors = peopleKeys.flatMap((key) => {
    const birthDate = peopleRow(draft, key).values.birthDate;
    if (!birthDate) return [];
    const label = peopleRowLabel(key);
    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(birthDate) ||
      Number.isNaN(Date.parse(birthDate)) ||
      new Date(birthDate).toISOString().slice(0, 10) !== birthDate
    )
      return [label + ': تاریخ تولد معتبر نیست.'];
    if (birthDate > today)
      return [label + ' (' + birthDate + '): تاریخ تولد نباید در آینده باشد.'];
    const latestBirthDate = adultBirthDateLimit(state, key);
    if (latestBirthDate && birthDate > latestBirthDate)
      return [label + ': سن مسافر بزرگسال باید حداقل ۱۲ سال باشد.'];
    return [];
  });
  if (birthErrors.length) throw new Error(birthErrors.join(' '));
  const international = salesRequiresPassportIdentity(state);
  const ids = new Set<string>(),
    nationalIds = new Set<string>();
  for (const key of peopleKeys) {
    const row = peopleRow(draft, key);
    const label = peopleRowLabel(key);
    if (row.reviewRequired)
      throw new Error(
        `${label}: نتیجه ثبت قبلی نیازمند بررسی است؛ پرونده موجود را انتخاب کنید.`,
      );
    validatePassport(row);
    if (international && key !== 'primary') {
      const v = row.values;
      if (
        !/^[A-Za-z][A-Za-z '-]*$/.test(v.passportFirstName.trim()) ||
        !/^[A-Za-z][A-Za-z '-]*$/.test(v.passportLastName.trim())
      )
        throw new Error(
          `${label}: نام و نام خانوادگی لاتین پاسپورت الزامی است.`,
        );
      if (!['M', 'F'].includes(v.gender))
        throw new Error(`${label}: جنسیت را با M یا F ثبت کنید.`);
      if (
        [
          v.nationalityCode,
          v.passportIssuingCountryCode,
          v.birthCountryCode,
        ].some((code) => !/^[A-Z]{3}$/.test(code.trim().toUpperCase()))
      )
        throw new Error(
          `${label}: ملیت، کشور صادرکننده و کشور محل تولد را با کد سه‌حرفی ISO ثبت کنید.`,
        );
    }
    if (row.person) {
      validateExistingPerson(row, international && key !== 'primary');
      if (key !== 'primary' && ids.has(row.person.id))
        throw new Error(
          'یک شخص دوبار انتخاب شده؛ مشتری حقیقی همان مسافر اول است و ردیف جدا نمی‌خواهد.',
        );
      if (key !== 'primary') ids.add(row.person.id);
    } else {
      try {
        peopleCreateInput(
          row,
          key === 'primary' ||
            (draft.mode === 'first-passenger' && key === 'p0'),
          key !== 'primary',
          international && key !== 'primary',
        );
      } catch (reason) {
        throw new Error(
          label +
            ': ' +
            (reason instanceof Error ? reason.message : 'اطلاعات ناقص است.'),
        );
      }
    }
    const nationalId = normalizeNationalId(row.values.nationalId);
    if (/^\d{10}$/.test(nationalId) && (key !== 'primary' || !row.person)) {
      if (nationalIds.has(nationalId))
        throw new Error(
          'کد ملی تکراری است؛ هر مسافر باید یک ردیف مستقل داشته باشد.',
        );
      nationalIds.add(nationalId);
    }
  }
  const passengers = keys.map((key) => ({
    customerId: key,
    displayName: key,
    birthDate: peopleRow(draft, key).values.birthDate,
    ageCategory: bookedSlotCategory(state, key),
  }));
  if (
    !state.legacyContract &&
    salesTravelDate(state) &&
    !salesPassengerCompositionMatches({ ...state, passengers })
  )
    throw new Error(
      'تعداد و رده سنی مسافران باید با ترکیب ثبت‌شده در مرحله اول یکسان باشد.',
    );
}
function registrationNames(row: PeopleRow, passportIdentity: boolean) {
  return {
    firstName:
      row.values.firstName.trim() ||
      (passportIdentity
        ? row.values.passportFirstName.trim().toUpperCase()
        : ''),
    lastName:
      row.values.lastName.trim() ||
      (passportIdentity
        ? row.values.passportLastName.trim().toUpperCase()
        : ''),
  };
}

function mutationNeedsReview(error: unknown) {
  return !(
    error instanceof CustomersApiError &&
    [400, 401, 403, 404, 413, 415, 422, 429].includes(error.status)
  );
}

function adoptRegisteredPerson(
  row: PeopleRow,
  profile: CustomerDetail,
): PeopleRow {
  const next = selectedPeopleRow(profile);
  for (const field of Object.keys(row.values) as (keyof PeopleValues)[])
    if (row.values[field]?.trim()) next.values[field] = row.values[field] ?? '';
  return {
    ...next,
    previousRegistrationRetained: Boolean(row.previousRegistrationRetained),
  };
}

// Keep explicit edits, never copy the previous person's untouched identity or contacts.
function replaceSelectedPerson(
  draft: SalesPeopleDraft,
  key: string,
  owner: CustomerDetail,
) {
  const row = peopleRow(draft, key);
  const next = refreshPeopleRow(row, owner);
  next.values.nationalId = existingPeopleBaseline(next).nationalId;
  next.previousRegistrationRetained = true;
  next.replacedPersonId = row.replacedPersonId ?? row.person!.id;
  const result = editPeopleRow(draft, key, next);
  const buyer = draft.buyerContact;
  if (
    buyer &&
    row.profile &&
    ((draft.mode === 'person' && key === 'primary') ||
      (draft.mode === 'first-passenger' && key === 'p0'))
  ) {
    const original = selectedBuyerContact(row.profile);
    const replacement = selectedBuyerContact(owner);
    result.buyerContact = {
      ...buyer,
      name: buyer.name === original.name ? '' : buyer.name,
      phone: buyer.phone === original.phone ? replacement.phone : buyer.phone,
      landline:
        (buyer.landline === original.landline
          ? replacement.landline
          : buyer.landline) ?? '',
      address:
        buyer.address === original.address
          ? replacement.address
          : buyer.address,
    };
  }
  return result;
}

export async function saveSalesPeopleDraft(
  state: SalesFormState,
  draft: SalesPeopleDraft,
  onProgress: (draft: SalesPeopleDraft) => void,
  api: Pick<typeof customersApi, 'create' | 'addContact'> &
    Partial<
      Pick<typeof customersApi, 'update' | 'detail' | 'registrationLookup'>
    > = customersApi,
) {
  draft = normalizeSalesPeopleDraft(draft);
  const contractAcquaintanceMethodId =
    draft.mode === 'organization'
      ? undefined
      : (draft.acquaintanceMethodId ??
        peopleRow(draft, 'p0').values.acquaintanceMethodId);
  if (contractAcquaintanceMethodId)
    draft = setSalesPeopleAcquaintanceMethod(
      draft,
      contractAcquaintanceMethodId,
    );
  let current = { ...draft, rows: { ...draft.rows } };
  const keys = passengerSlotKeys(state);
  const passportIdentity = salesRequiresPassportIdentity(state);
  const peopleKeys = [...(draft.mode === 'person' ? ['primary'] : []), ...keys];
  const resolveEditedId = async (key: string) => {
    const row = peopleRow(current, key);
    if (!row.person || !row.profile || !api.registrationLookup) return false;
    const nationalId = normalizeNationalId(row.values.nationalId);
    if (
      nationalId ===
        normalizeNationalId(existingPeopleBaseline(row).nationalId) ||
      !isValidIranianNationalId(nationalId)
    )
      return false;
    const { data: owner } = await api.registrationLookup({
      nationalId,
      matchByNationalId: true,
      ...registrationNames(row, passportIdentity && key !== 'primary'),
    });
    if (!owner || owner.id === row.person.id) return false;
    if (
      owner.nationalId &&
      normalizeNationalId(owner.nationalId) !== nationalId
    )
      throw new Error(
        'کد ملی پرونده تغییر کرده است. اطلاعات مسافر را دوباره بررسی کنید.',
      );
    current = replaceSelectedPerson(current, key, owner);
    return true;
  };
  for (const key of peopleKeys) {
    let row = peopleRow(current, key);
    if (!row.reviewRequired && !(row.person && !row.profile)) continue;
    if (
      !row.person &&
      !normalizeNationalId(row.values.nationalId) &&
      row.pendingRegistration
    ) {
      const profile = (
        await api.create(
          row.pendingRegistration.input,
          row.pendingRegistration.key,
        )
      ).data;
      current = editPeopleRow(
        current,
        key,
        adoptRegisteredPerson(row, profile),
      );
      onProgress(current);
      continue;
    }
    if (!row.person && !normalizeNationalId(row.values.nationalId))
      throw new Error(
        'نتیجه ثبت مشتری قطعی نیست؛ پرونده موجود مشتری را انتخاب کنید تا ثبت تکراری انجام نشود.',
      );
    if (row.person ? !api.detail : !api.registrationLookup)
      throw new Error(
        'نتیجه ثبت قبلی نیازمند بررسی است؛ اتصال بازیابی در دسترس نیست.',
      );
    let profile: CustomerDetail | null;
    if (row.person)
      profile = (await api.detail!(row.person.id, 'customer-verification'))
        .data;
    else {
      const nationalId = normalizeNationalId(row.values.nationalId);
      if (row.pendingNationalId && row.pendingNationalId !== nationalId) {
        const previous = (
          await api.registrationLookup!({
            nationalId: row.pendingNationalId,
            ...registrationNames(row, passportIdentity && key !== 'primary'),
            matchByNationalId: true,
          })
        ).data;
        row = {
          ...row,
          previousRegistrationRetained:
            Boolean(previous) || Boolean(row.previousRegistrationRetained),
        };
        current = editPeopleRow(current, key, row);
        onProgress(current);
      }
      profile = (
        await api.registrationLookup!({
          matchByNationalId: true,
          nationalId,
          ...registrationNames(row, passportIdentity && key !== 'primary'),
          ...(row.values.birthDate ? { birthDate: row.values.birthDate } : {}),
        })
      ).data;
    }
    const next = profile
      ? row.person
        ? refreshPeopleRow(row, profile)
        : adoptRegisteredPerson(row, profile)
      : { ...row, reviewRequired: false, pendingNationalId: '' };
    current = editPeopleRow(current, key, next);
    onProgress(current);
  }
  // Resolve all corrected identities before validating the party or writing any profile.
  const beforeLookup = current;
  for (const key of peopleKeys) await resolveEditedId(key);
  validateSalesPeopleDraft(state, current);
  if (current !== beforeLookup) onProgress(current);
  for (const key of peopleKeys) {
    const row = peopleRow(current, key);
    if (row.person) {
      const customerRole =
        key === 'primary' || (draft.mode === 'first-passenger' && key === 'p0');
      const profile = row.profile;
      const baseline = existingPeopleBaseline(row);
      const { values } = row;
      const changed = (field: keyof PeopleValues) =>
        values[field] !== baseline[field];
      const identityChanged =
        profile &&
        (
          [
            'firstName',
            'lastName',
            'nationalId',
            'birthDate',
            'passportFirstName',
            'passportLastName',
            'gender',
            'nationalityCode',
            'passportIssuingCountryCode',
            'birthCountryCode',
          ] as const
        ).some(changed);
      const passportChanged =
        profile &&
        (row.values.passportExpiryDate !== (profile.passportExpiryDate ?? '') ||
          row.values.passportNumber !==
            (row.savedPassportNumber ??
              profile.passportNumber ??
              profile.maskedPassportNumber ??
              ''));
      const needsRole =
        profile &&
        ((customerRole && !profile.roles.includes('customer')) ||
          (key !== 'primary' && !profile.roles.includes('passenger')));
      const acquaintanceChanged =
        profile &&
        row.values.acquaintanceMethodId !== undefined &&
        row.values.acquaintanceMethodId !==
          (baseline.acquaintanceMethodId ?? profile.acquaintanceMethodId ?? '');
      if (
        passportChanged ||
        needsRole ||
        identityChanged ||
        acquaintanceChanged
      ) {
        if (!api.update) throw new Error('اتصال ویرایش مشتری در دسترس نیست.');
        const roles = [
          ...new Set([
            ...profile.roles,
            ...(customerRole ? ['customer' as const] : []),
            ...(key !== 'primary' ? ['passenger' as const] : []),
          ]),
        ];
        const number = row.values.passportNumber.trim();
        let updated: CustomerDetail;
        try {
          updated = (
            await api.update(row.person.id, {
              kind: 'person',
              displayName: Object.values(
                registrationNames(row, passportIdentity && key !== 'primary'),
              ).join(' '),
              ...registrationNames(row, passportIdentity && key !== 'primary'),
              acquaintanceMethodId: acquaintanceChanged
                ? row.values.acquaintanceMethodId || null
                : profile.acquaintanceMethodId,
              roles,
              version: profile.version,
              ...(row.values.nationalId !== baseline.nationalId
                ? { nationalId: normalizeNationalId(row.values.nationalId) }
                : {}),
              ...(changed('birthDate') && values.birthDate
                ? { birthDate: values.birthDate }
                : {}),
              ...(changed('passportFirstName')
                ? {
                    passportFirstName:
                      values.passportFirstName.trim().toUpperCase() || null,
                  }
                : {}),
              ...(changed('passportLastName')
                ? {
                    passportLastName:
                      values.passportLastName.trim().toUpperCase() || null,
                  }
                : {}),
              ...(changed('gender')
                ? { gender: (values.gender || null) as 'M' | 'F' | null }
                : {}),
              ...(changed('nationalityCode')
                ? {
                    nationalityCode:
                      values.nationalityCode.trim().toUpperCase() || null,
                  }
                : {}),
              ...(changed('passportIssuingCountryCode')
                ? {
                    passportIssuingCountryCode:
                      values.passportIssuingCountryCode.trim().toUpperCase() ||
                      null,
                  }
                : {}),
              ...(changed('birthCountryCode')
                ? {
                    birthCountryCode:
                      values.birthCountryCode.trim().toUpperCase() || null,
                  }
                : {}),
              ...(values.passportExpiryDate !==
              (profile.passportExpiryDate ?? '')
                ? { passportExpiryDate: row.values.passportExpiryDate || null }
                : {}),
              ...(passportChanged &&
              number &&
              number !== profile.maskedPassportNumber &&
              number !== profile.passportNumber
                ? { passportNumber: number }
                : {}),
            })
          ).data;
        } catch (error) {
          // Another session may have registered the ID since the lookup.
          if (
            error instanceof CustomersApiError &&
            error.status === 409 &&
            error.code === 'CUSTOMER_NATIONAL_ID_EXISTS' &&
            (await resolveEditedId(key))
          ) {
            validateSalesPeopleDraft(state, current);
            onProgress(current);
            return saveSalesPeopleDraft(state, current, onProgress, api);
          }
          current = editPeopleRow(current, key, {
            ...row,
            reviewRequired: mutationNeedsReview(error),
          });
          onProgress(current);
          if (error instanceof CustomersApiError && error.status === 400)
            throw new Error(peopleRowLabel(key) + ': ' + error.message, {
              cause: error,
            });
          throw error;
        }
        current = editPeopleRow(current, key, {
          ...row,
          profile: updated,
          person: { id: updated.id, displayName: updated.displayName },
          savedPassportNumber: row.values.passportNumber,
          savedValues: {
            ...row.values,
            phone: baseline.phone,
            email: baseline.email,
          },
        });
        onProgress(current);
      }
      if (profile) {
        for (const field of ['phone', 'email'] as const) {
          if (
            row.values[field].trim().toLowerCase() ===
            baseline[field].trim().toLowerCase()
          )
            continue;
          try {
            const latest = peopleRow(current, key);
            const updated = (
              await api.addContact(row.person.id, {
                type: field,
                value: row.values[field].trim(),
                label: 'اصلاح از قرارداد',
                isPrimary: true,
                version: latest.profile!.version,
              })
            ).data;
            current = editPeopleRow(current, key, {
              ...latest,
              profile: updated,
              savedValues: {
                ...existingPeopleBaseline(latest),
                [field]: row.values[field],
              },
            });
            onProgress(current);
          } catch (error) {
            current = editPeopleRow(current, key, {
              ...peopleRow(current, key),
              reviewRequired: mutationNeedsReview(error),
            });
            onProgress(current);
            throw new Error(
              'ثبت تماس کامل نشد؛ با تأیید دوباره، ثبت قبلی خودکار بررسی می‌شود. ' +
                (error instanceof Error ? error.message : ''),
            );
          }
        }
      }
      continue;
    }
    let created: CustomerDetail;
    const registrationInput = peopleCreateInput(
      row,
      key === 'primary' || (draft.mode === 'first-passenger' && key === 'p0'),
      key !== 'primary',
      passportIdentity && key !== 'primary',
    );
    const registration =
      row.pendingRegistration &&
      JSON.stringify(row.pendingRegistration.input) ===
        JSON.stringify(registrationInput)
        ? row.pendingRegistration
        : { key: crypto.randomUUID(), input: registrationInput };
    try {
      created = (await api.create(registration.input, registration.key)).data;
    } catch (error) {
      const uncertain =
        mutationNeedsReview(error) &&
        !(error instanceof CustomersApiError && error.status === 409);
      current = editPeopleRow(current, key, {
        ...row,
        reviewRequired: uncertain,
        ...(uncertain
          ? {
              pendingNationalId: normalizeNationalId(row.values.nationalId),
              pendingRegistration: registration,
            }
          : {}),
      });
      onProgress(current);
      if (
        error instanceof CustomersApiError &&
        error.status === 409 &&
        error.code === 'CUSTOMER_NATIONAL_ID_EXISTS' &&
        api.registrationLookup
      ) {
        const existing = (
          await api.registrationLookup({
            nationalId: normalizeNationalId(row.values.nationalId),
            ...registrationNames(row, passportIdentity && key !== 'primary'),
            matchByNationalId: true,
            ...(row.values.birthDate
              ? { birthDate: row.values.birthDate }
              : {}),
          })
        ).data;
        if (existing) {
          current = editPeopleRow(
            current,
            key,
            adoptRegisteredPerson(row, existing),
          );
          onProgress(current);
          return saveSalesPeopleDraft(state, current, onProgress, api);
        }
      }
      throw new Error(
        peopleRowLabel(key) +
          ': ' +
          (uncertain
            ? 'ثبت شخص قطعی نشد؛ با تأیید دوباره، پرونده قبلی خودکار بررسی می‌شود. '
            : 'ثبت شخص انجام نشد؛ مورد زیر را اصلاح و دوباره تأیید کنید. ') +
          (error instanceof Error ? error.message : ''),
      );
    }
    current = {
      ...current,
      rows: {
        ...current.rows,
        [key]: {
          ...row,
          person: { id: created.id, displayName: created.displayName },
          profile: created,
          savedPassportNumber: row.values.passportNumber,
          savedValues: { ...row.values, phone: '', email: '' },
        },
      },
    };
    onProgress(current);
    try {
      if (row.values.phone.trim()) {
        created = (
          await api.addContact(created.id, {
            type: 'phone',
            value: row.values.phone.trim(),
            label: 'اصلی',
            isPrimary: true,
            version: created.version,
          })
        ).data;
        current = editPeopleRow(current, key, {
          ...peopleRow(current, key),
          profile: created,
          savedValues: {
            ...existingPeopleBaseline(peopleRow(current, key)),
            phone: row.values.phone,
          },
        });
        onProgress(current);
      }
      if (row.values.email.trim()) {
        created = (
          await api.addContact(created.id, {
            type: 'email',
            value: row.values.email.trim().toLowerCase(),
            label: 'اصلی',
            isPrimary: !row.values.phone.trim(),
            version: created.version,
          })
        ).data;
      }
      current = editPeopleRow(current, key, {
        ...current.rows[key]!,
        profile: created,
        savedValues: { ...row.values },
      });
      onProgress(current);
    } catch (error) {
      current = editPeopleRow(current, key, {
        ...current.rows[key]!,
        reviewRequired: mutationNeedsReview(error),
      });
      onProgress(current);
      throw new Error(
        'پرونده شخص ایجاد شد ولی ثبت تماس کامل نشد؛ با تأیید دوباره از همین‌جا ادامه دهید. ' +
          (error instanceof Error ? error.message : ''),
      );
    }
  }
  if (draft.mode === 'first-passenger')
    current = editPeopleRow(current, 'p0', peopleRow(current, 'p0'));
  validateSalesPeopleDraft(state, current);
  const passengers = keys.map((key) => {
    const row = peopleRow(current, key);
    const childAgeBand = bookedSlotChildBand(state, key);
    return {
      customerId: row.person!.id,
      displayName:
        passportIdentity &&
        row.values.passportFirstName.trim() &&
        row.values.passportLastName.trim()
          ? `${row.values.passportFirstName.trim()} ${row.values.passportLastName.trim()}`.toUpperCase()
          : row.person!.displayName,
      birthDate: row.values.birthDate,
      ...(childAgeBand ? { childAgeBand } : {}),
      ...(!row.values.birthDate
        ? { ageCategory: bookedSlotCategory(state, key) }
        : {}),
    };
  });
  const customer =
    draft.mode === 'organization'
      ? draft.organization!
      : peopleRow(current, draft.mode === 'person' ? 'primary' : 'p0').person!;
  const buyer = current.buyerContact;
  const assignment = <T>(
    entries: Record<string, T> | undefined,
    key: string,
    id: string,
  ) => {
    const previous = peopleRow(current, key).replacedPersonId;
    return (
      entries?.[id] ??
      (previous ? entries?.[previous] : undefined) ??
      entries?.[key]
    );
  };
  const buyerContact = buyer
    ? {
        name: buyer.name.trim() || customer.displayName,
        phone: buyer.phone.trim(),
        address: buyer.address.trim(),
        postalCode: buyer.postalCode.trim(),
        ...(buyer.landline !== undefined
          ? { landline: buyer.landline.trim() }
          : {}),
      }
    : undefined;
  return {
    draft: buyerContact ? { ...current, buyerContact } : current,
    patch: {
      passengers,
      customerId: customer.id,
      customerName: buyerContact?.name || customer.displayName,
      ...(buyerContact ? { buyerContact } : {}),
      customerKind:
        draft.mode === 'organization'
          ? ('organization' as const)
          : ('person' as const),
      customerOrganizationId:
        draft.mode === 'organization'
          ? (draft.organization?.organizationId ?? '')
          : '',
      firstPassengerIsCustomer: draft.mode === 'first-passenger',
      passengerFlightDirections: Object.fromEntries(
        keys.map((key, index) => {
          const id = passengers[index]!.customerId;
          return [
            id,
            assignment(state.passengerFlightDirections, key, id) ??
              salesDirections(state, 'FLIGHT'),
          ];
        }),
      ),
      passengerTransferDirections: Object.fromEntries(
        keys.flatMap((key, index) => {
          const id = passengers[index]!.customerId;
          const directions = assignment(
            state.passengerTransferDirections,
            key,
            id,
          );
          return directions ? [[id, directions]] : [];
        }),
      ),
      passengerHotelStays: Object.fromEntries(
        keys.flatMap((key, index) => {
          const id = passengers[index]!.customerId;
          const stay = assignment(state.passengerHotelStays, key, id);
          return stay ? [[id, stay]] : [];
        }),
      ),
      ...(state.passengerHotelPrices !== undefined
        ? {
            passengerHotelPrices: Object.fromEntries(
              keys.map((key, index) => [
                passengers[index]!.customerId,
                assignment(
                  state.passengerHotelPrices,
                  key,
                  passengers[index]!.customerId,
                ) ?? [],
              ]),
            ),
          }
        : {}),
      hotel: {
        ...state.hotel,
        guestCustomerIds: passengers
          .filter((person, index) => {
            const key = keys[index]!;
            if (usesRoomDrivenGuests(state))
              return !(state.flightOnlyPassengers ?? []).some(
                (p) => p.key === key,
              );
            const previous = peopleRow(current, key).replacedPersonId;
            const id =
              previous &&
              !state.passengers.some((p) => p.customerId === person.customerId)
                ? previous
                : person.customerId;
            return (
              !state.passengers.some((old) => old.customerId === id) ||
              state.hotel.guestCustomerIds === undefined ||
              state.hotel.guestCustomerIds.includes(id)
            );
          })
          .map((person) => person.customerId),
      },
    },
  };
}
