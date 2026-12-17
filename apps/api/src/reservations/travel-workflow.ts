import { isDeepStrictEqual } from 'node:util';
import { isOptionalOperationReason } from '@nora/contracts';
import { validateVoucherSettings } from './voucher-settings';
import { validateTicketFlightNumbers } from '@nora/contracts';
import type {
  TravelWorkflowCommandV1,
  TravelWorkflowStateV1,
} from '@nora/contracts';

export const initialTravelWorkflow = (): TravelWorkflowStateV1 => ({
  version: 0,
  supplierStatus: 'NEW',
  supplierReference: '',
  insuranceIssued: false,
  insuranceReference: '',
  voucherIssued: false,
  insuranceWarningAcknowledged: false,
  branding: null,
  roomOrder: [],
  ageOverrides: {},
  note: '',
  updatedAt: null,
  updatedByUserId: null,
});

/** Pure transition rules; untrusted commands are validated before any persistence. */
export function transitionTravelWorkflow(
  current: TravelWorkflowStateV1,
  command: TravelWorkflowCommandV1,
  passengerIds: readonly string[],
  flightKeys: readonly string[] = [],
  allowAggregateSupplierForm = false,
  hotelKeys: readonly string[] = [],
  allowSharedGroup = true,
  requiresTransferParty = true,
  issueOnSupplierConfirmation = true,
): TravelWorkflowStateV1 {
  if (
    !command ||
    !Number.isSafeInteger(command.expectedVersion) ||
    command.expectedVersion !== current.version
  )
    throw new Error('نسخه تغییر کرده است؛ اطلاعات را دوباره دریافت کنید.');
  if (
    !isOptionalOperationReason(command.note, 500) ||
    (command.action === 'NOTE' && !command.note?.trim())
  )
    throw new Error('دلیل عملیات را تا ۵۰۰ نویسه وارد کنید.');
  if (
    current.supplierStatus === 'CANCELLED' &&
    !['NOTE', 'VOUCHER_SETTINGS', 'REOPEN'].includes(command.action)
  )
    throw new Error('این درخواست بسته شده است و قابل تغییر نیست.');
  if (
    current.voucherIssued &&
    !command.hotelStayKey &&
    ![
      'NOTE',
      'VOUCHER_SETTINGS',
      'SUPPLIER_FORM_SETTINGS',
      ...(current.sentSupplierFormSettings
        ? (['REQUEST_SUPPLIER'] as const)
        : []),
      'TABLE_STATUS',
      'TICKET_FLIGHT_NUMBERS',
    ].includes(command.action)
  )
    throw new Error('این درخواست بسته شده است و قابل تغییر نیست.');
  const primarySettings =
    current.hotelSupplierForms?.[hotelKeys[0] ?? '']?.settings ??
    current.supplierFormSettings;
  if (
    allowSharedGroup &&
    command.action === 'REQUEST_SUPPLIER' &&
    command.hotelStayKey === hotelKeys[0] &&
    hotelKeys.length > 1 &&
    primarySettings?.sharedHotelBroker === true
  ) {
    const brokerId = primarySettings.brokerId;
    if (
      requiresTransferParty &&
      (!brokerId ||
        hotelKeys.some(
          (key, index) =>
            (
              current.hotelSupplierForms?.[key]?.settings ??
              (index === 0 ? current.supplierFormSettings : undefined)
            )?.brokerId !== brokerId,
        ))
    )
      throw Error('ابتدا فرم همه هتل‌ها را با کارگزار مشترک ذخیره کنید.');
    let grouped = current;
    for (const key of hotelKeys)
      grouped = transitionTravelWorkflow(
        grouped,
        { ...command, hotelStayKey: key, expectedVersion: grouped.version },
        passengerIds,
        flightKeys,
        allowAggregateSupplierForm,
        hotelKeys,
        false,
        requiresTransferParty,
      );
    grouped.version = current.version + 1;
    grouped.sentSupplierFormVersion = grouped.version;
    for (const key of hotelKeys)
      grouped.hotelSupplierForms![key]!.sentVersion = grouped.version;
    return grouped;
  }
  if (command.hotelStayKey !== undefined) {
    const key = command.hotelStayKey;
    if (
      !hotelKeys.includes(key) ||
      !['SUPPLIER_FORM_SETTINGS', 'REQUEST_SUPPLIER'].includes(command.action)
    )
      throw Error('اقامت هتل انتخاب‌شده معتبر نیست.');
    const entry = current.hotelSupplierForms?.[key];
    const scoped = {
      ...current,
      supplierStatus: entry?.status ?? ('NEW' as const),
      voucherIssued: false,
      supplierFormSettings: entry?.settings,
      sentSupplierFormSettings: entry?.sentSettings,
      sentSupplierFormVersion: entry?.sentVersion,
    } as TravelWorkflowStateV1;
    if (!entry && key === hotelKeys[0]) {
      if (current.supplierFormSettings)
        scoped.supplierFormSettings = current.supplierFormSettings;
      if (current.sentSupplierFormSettings)
        scoped.sentSupplierFormSettings = current.sentSupplierFormSettings;
      if (current.sentSupplierFormVersion !== undefined)
        scoped.sentSupplierFormVersion = current.sentSupplierFormVersion;
    }
    if (!scoped.supplierFormSettings) delete scoped.supplierFormSettings;
    if (!scoped.sentSupplierFormSettings)
      delete scoped.sentSupplierFormSettings;
    if (scoped.sentSupplierFormVersion === undefined)
      delete scoped.sentSupplierFormVersion;
    const { hotelStayKey: _key, ...action } = command;
    void _key;
    const result = transitionTravelWorkflow(
      scoped,
      action,
      passengerIds,
      flightKeys,
      allowAggregateSupplierForm,
      [],
      true,
      requiresTransferParty,
    );
    return {
      ...current,
      version: result.version,
      ...(command.action === 'REQUEST_SUPPLIER' &&
      current.supplierStatus === 'NEW'
        ? { supplierStatus: 'REQUESTED' as const }
        : {}),
      ...(key === hotelKeys[0]
        ? {
            ...(result.supplierFormSettings
              ? { supplierFormSettings: result.supplierFormSettings }
              : {}),
            ...(result.sentSupplierFormSettings
              ? { sentSupplierFormSettings: result.sentSupplierFormSettings }
              : {}),
            ...(result.sentSupplierFormVersion !== undefined
              ? { sentSupplierFormVersion: result.sentSupplierFormVersion }
              : {}),
          }
        : {}),
      hotelSupplierForms: {
        ...current.hotelSupplierForms,
        [key]: {
          ...(result.supplierFormSettings
            ? { settings: result.supplierFormSettings }
            : {}),
          ...(result.sentSupplierFormSettings
            ? { sentSettings: result.sentSupplierFormSettings }
            : {}),
          ...(result.sentSupplierFormVersion !== undefined
            ? { sentVersion: result.sentSupplierFormVersion }
            : {}),
          status:
            result.supplierStatus === 'REQUESTED'
              ? ('REQUESTED' as const)
              : ('NEW' as const),
        },
      },
    } as TravelWorkflowStateV1;
  }
  const next = {
    ...current,
    version: current.version + 1,
    note: (command.note ?? '').trim(),
  };
  switch (command.action) {
    case 'TICKET_FLIGHT_NUMBERS':
      next.ticketFlightNumbers = validateTicketFlightNumbers(
        command.ticketFlightNumbers,
        flightKeys,
      );
      break;
    case 'TABLE_STATUS': {
      const keys = [
        'visaRequested',
        'visaConfirmed',
        'flightRequested',
        'flightConfirmed',
      ] as const;
      if (
        !command.tableFlag ||
        !keys.includes(command.tableFlag) ||
        typeof command.checked !== 'boolean'
      )
        throw new Error('وضعیت اقدام معتبر نیست.');
      const requested = command.tableFlag.startsWith('visa')
        ? 'visaRequested'
        : 'flightRequested';
      const confirmed = command.tableFlag.startsWith('visa')
        ? 'visaConfirmed'
        : 'flightConfirmed';
      if (
        command.tableFlag === confirmed &&
        command.checked &&
        !current.tableFlags?.[requested]?.checked
      )
        throw new Error('ابتدا تیک اقدام را ثبت کنید.');
      if (
        command.tableFlag === requested &&
        !command.checked &&
        current.tableFlags?.[confirmed]?.checked
      )
        throw new Error('ابتدا تیک تأیید را بردارید.');
      next.tableFlags = {
        ...current.tableFlags,
        [command.tableFlag]: {
          checked: command.checked,
          updatedAt: '',
          updatedByUserId: '',
        },
      };
      break;
    }
    case 'SUPPLIER_FORM_SETTINGS':
      next.note = current.note;
      if (command.applyToContractAndVoucher)
        throw new Error(
          'اصلاح عملیاتی فقط در فرم رزواسیون ثبت می‌شود و قرارداد فروش را تغییر نمی‌دهد.',
        );
      next.supplierFormSettings = validateVoucherSettings(
        command.voucherSettings,
        passengerIds,
        allowAggregateSupplierForm,
      );
      if (
        next.supplierFormSettings.supplierFormPrices === undefined &&
        current.supplierFormSettings?.supplierFormPrices !== undefined
      )
        next.supplierFormSettings.supplierFormPrices = structuredClone(
          current.supplierFormSettings.supplierFormPrices,
        );
      if (
        command.voucherSettings?.hotelRoomPrices === undefined &&
        current.supplierFormSettings?.hotelRoomPrices &&
        current.supplierFormSettings.brokerId ===
          next.supplierFormSettings.brokerId &&
        isDeepStrictEqual(
          current.supplierFormSettings.rooms,
          next.supplierFormSettings.rooms,
        )
      )
        next.supplierFormSettings.hotelRoomPrices = structuredClone(
          current.supplierFormSettings.hotelRoomPrices,
        );
      if (hotelKeys[0] && current.hotelSupplierForms?.[hotelKeys[0]])
        next.hotelSupplierForms = {
          ...current.hotelSupplierForms,
          [hotelKeys[0]]: {
            ...current.hotelSupplierForms[hotelKeys[0]]!,
            settings: next.supplierFormSettings,
          },
        };
      break;
    case 'VOUCHER_SETTINGS':
      if (current.supplierStatus === 'CANCELLED')
        throw new Error('درخواست ابطال شده است.');
      next.voucherSettings = validateVoucherSettings(
        command.voucherSettings,
        passengerIds,
      );
      break;
    case 'NOTE':
      if ((current.reservationNotes?.length ?? 0) >= 100)
        throw new Error('حداکثر تعداد یادداشت‌ها ثبت شده است.');
      next.reservationNotes = [
        ...(current.reservationNotes ?? []),
        (command.note ?? '').trim(),
      ];
      next.note = current.note;
      break;
    case 'BRANDING':
      break;
    case 'REQUEST_SUPPLIER':
      if (!requiresTransferParty && !current.supplierFormSettings)
        throw Error(
          'ابتدا فرم رزرواسیون را آماده و ارسال درخواست به کارگزار را ثبت کنید.',
        );
      if (
        requiresTransferParty &&
        current.supplierFormSettings?.hotelTransferSeparate &&
        (!current.supplierFormSettings.transferBrokerId ||
          (current.supplierFormSettings.hotelTransferSplit &&
            !current.supplierFormSettings.hotelTransferReturn?.brokerId))
      )
        throw Error(
          'پیش از صدور فرم رزرواسیون، کارگزار را انتخاب و ذخیره کنید.',
        );
      if (requiresTransferParty && !current.supplierFormSettings?.brokerId)
        throw new Error(
          'پیش از صدور فرم رزرواسیون، کارگزار را انتخاب و ذخیره کنید.',
        );
      if (
        !['NEW', 'REQUESTED'].includes(current.supplierStatus) &&
        !(
          current.supplierStatus === 'CONFIRMED' &&
          current.sentSupplierFormSettings
        )
      )
        throw new Error('ثبت ارسال در این وضعیت ممکن نیست.');
      next.supplierStatus =
        current.supplierStatus === 'CONFIRMED' ? 'CONFIRMED' : 'REQUESTED';
      if (current.supplierFormSettings)
        next.sentSupplierFormSettings = structuredClone(
          current.supplierFormSettings,
        );
      next.sentSupplierFormVersion = next.version;
      if (
        hotelKeys[0] &&
        current.hotelSupplierForms?.[hotelKeys[0]] &&
        next.supplierFormSettings
      )
        next.hotelSupplierForms = {
          ...current.hotelSupplierForms,
          [hotelKeys[0]]: {
            ...current.hotelSupplierForms[hotelKeys[0]]!,
            settings: next.supplierFormSettings,
            sentSettings: structuredClone(next.supplierFormSettings),
            sentVersion: next.version,
            status: 'REQUESTED',
          },
        };
      break;
    case 'CONFIRM_SUPPLIER': {
      if (current.supplierStatus !== 'REQUESTED')
        throw new Error('ابتدا ارسال درخواست برای کارگزار را ثبت کنید.');
      if (
        typeof command.supplierReference !== 'string' ||
        command.supplierReference.length > 200
      )
        throw new Error('مرجع تأیید کارگزار باید حداکثر ۲۰۰ نویسه باشد.');
      next.supplierStatus = 'CONFIRMED';
      next.supplierReference = command.supplierReference.trim();
      if (!issueOnSupplierConfirmation) break;
      if (requiresTransferParty && !current.voucherSettings?.brokerId)
        throw new Error(
          'پیش از صدور واچر، کارگزار را در تنظیمات واچر ثبت کنید.',
        );
      if (
        requiresTransferParty &&
        current.sentSupplierFormSettings?.brokerId &&
        current.voucherSettings?.brokerId !==
          current.sentSupplierFormSettings.brokerId
      )
        throw new Error('تورلیدر باید از کارگزار فرم صادرشده انتخاب شود.');
      if (
        !current.insuranceIssued &&
        command.acknowledgeMissingInsurance !== true
      )
        throw new Error('بیمه صادر نشده است؛ ادامه بدون بیمه را تأیید کنید.');
      next.voucherIssued = true;
      next.insuranceWarningAcknowledged = !current.insuranceIssued;
      break;
    }
    case 'CANCEL':
      next.supplierStatus = 'CANCELLED';
      break;
    case 'REOPEN':
      if (current.supplierStatus !== 'CANCELLED')
        throw new Error('فقط درخواست ابطال‌شده قابل بازگردانی است.');
      next.supplierStatus = 'NEW';
      next.supplierReference = '';
      next.voucherIssued = false;
      next.insuranceWarningAcknowledged = false;
      break;
    case 'INSURANCE':
      if (
        typeof command.insuranceReference !== 'string' ||
        !command.insuranceReference.trim() ||
        command.insuranceReference.length > 200
      )
        throw new Error('شماره بیمه‌نامه صادرشده الزامی است.');
      next.insuranceIssued = true;
      next.insuranceReference = command.insuranceReference.trim();
      break;
    case 'ISSUE_VOUCHER':
      if (current.supplierStatus !== 'CONFIRMED')
        throw new Error('ابتدا تأیید کارگزار را ثبت کنید.');
      if (requiresTransferParty && !current.voucherSettings?.brokerId)
        throw new Error(
          'پیش از صدور واچر، کارگزار را در تنظیمات واچر ثبت کنید.',
        );
      if (
        requiresTransferParty &&
        current.sentSupplierFormSettings?.brokerId &&
        current.voucherSettings?.brokerId !==
          current.sentSupplierFormSettings.brokerId
      )
        throw new Error('تورلیدر باید از کارگزار فرم صادرشده انتخاب شود.');
      if (
        !current.insuranceIssued &&
        command.acknowledgeMissingInsurance !== true
      )
        throw new Error('بیمه صادر نشده است؛ ادامه بدون بیمه را تأیید کنید.');
      next.voucherIssued = true;
      next.insuranceWarningAcknowledged = !current.insuranceIssued;
      break;
    case 'ARRANGEMENT': {
      if (
        !Array.isArray(command.roomOrder) ||
        command.roomOrder.length !== passengerIds.length ||
        new Set(command.roomOrder).size !== passengerIds.length ||
        command.roomOrder.some((id) => !passengerIds.includes(id))
      )
        throw new Error(
          'ترتیب اسکان باید همه مسافران همین قرارداد را دقیقاً یک بار داشته باشد.',
        );
      if (
        !command.ageOverrides ||
        typeof command.ageOverrides !== 'object' ||
        Array.isArray(command.ageOverrides) ||
        Object.entries(command.ageOverrides).some(
          ([id, age]) =>
            !passengerIds.includes(id) ||
            !['ADULT', 'CHILD', 'INFANT'].includes(age),
        )
      )
        throw new Error('رده سنی عملیاتی معتبر نیست.');
      next.roomOrder = [...command.roomOrder];
      next.ageOverrides = { ...command.ageOverrides };
      break;
    }
    default:
      throw new Error('عملیات معتبر نیست.');
  }
  return next;
}
