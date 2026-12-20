'use client';
import { currencySymbol } from '@/lib/currency-symbol';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  hotelNights,
  moneyDecimal,
  moneyUnits,
  resolveSalesPrice,
  salesContractFlights,
  reservationHotelStays,
  salesRoomDisplayName,
  type ReservationContractDetailsV1,
  type CustomerDetail,
} from '@nora/contracts';
import { customersApi } from '@/modules/customers/api/client';
import { formatSalesMoney } from '@/components/ui/money-input';
import { masterDataApi } from '@/modules/master-data/api/client';
import { travelRequest } from './travel-workflow-form';
import { useReservationFormReferences } from './reservation-form-sheet';
import {
  reservationFormData,
  reservationHotelMeal,
  reservationPublishedMeal,
  type ReservationFormIntake,
  type ReservationFormReferences,
} from '../model/reservation-form';
import type { RequestView } from '../foundation/model';
import { statusLabels } from '../foundation/model';
import styles from './reservation-general-details.module.css';

const unavailable = 'در اطلاعات قرارداد ثبت نشده';
export const RESERVATION_CUSTOMER_AUDIT_REASON = 'support-request';
const text = (value: unknown) =>
  typeof value === 'string' && value.trim() ? value.trim() : unavailable;
type ServiceCalendar = 'persian' | 'gregorian';
const dateTime = (value?: string, calendar?: ServiceCalendar) =>
  value && Number.isFinite(Date.parse(value))
    ? new Date(value).toLocaleString(
        calendar === 'gregorian' ? 'en-GB' : 'fa-IR',
        calendar ? { timeZone: 'Asia/Tehran' } : undefined,
      )
    : unavailable;
const date = (value?: string, calendar: ServiceCalendar = 'persian') =>
  value && Number.isFinite(Date.parse(value))
    ? new Date(value).toLocaleDateString(
        calendar === 'gregorian' ? 'en-GB' : 'fa-IR',
        {
          timeZone: value.length === 10 ? 'UTC' : 'Asia/Tehran',
        },
      )
    : unavailable;

type Group = { title: string; fields: readonly [string, ReactNode][] };

type CustomerDetailLoader = (
  id: string,
  sensitiveReadReason?: string,
) => Promise<{ data: CustomerDetail }>;

export async function loadReservationContractParty(
  customerId: string,
  detail: CustomerDetailLoader = customersApi.detail,
) {
  try {
    return {
      customer: (await detail(customerId, RESERVATION_CUSTOMER_AUDIT_REASON))
        .data,
      sensitive: true,
    };
  } catch {
    return { customer: (await detail(customerId)).data, sensitive: false };
  }
}

function priceSummary(intake: ReservationFormIntake) {
  const totals = new Map<string, { day: bigint; agreed: bigint }>();
  let nights = 1;
  try {
    if (intake.snapshot.hotelSelection)
      nights = hotelNights(
        intake.snapshot.hotelSelection.checkInDate,
        intake.snapshot.hotelSelection.checkOutDate,
      );
  } catch {
    nights = 1;
  }
  for (const service of intake.snapshot.serviceSelections)
    for (const price of service.pricing ?? []) {
      try {
        const resolved = resolveSalesPrice(
          price,
          service.kind === 'HOTEL' ? nights : 1,
          service.kind === 'HOTEL',
        );
        const current = totals.get(price.currencyCode) ?? {
          day: 0n,
          agreed: 0n,
        };
        current.day += moneyUnits(resolved.dayTotal);
        current.agreed += moneyUnits(resolved.agreedTotal);
        totals.set(price.currencyCode, current);
      } catch {
        // Invalid legacy pricing is omitted instead of being guessed.
      }
    }
  const render = (kind: 'day' | 'agreed' | 'discount') =>
    [...totals]
      .map(([currency, amount]) => {
        const value =
          kind === 'discount' ? amount.day - amount.agreed : amount[kind];
        return `${formatSalesMoney(moneyDecimal(value))} ${currencySymbol(currency)}`;
      })
      .join(' · ') || unavailable;
  return {
    currencies: [...totals.keys()].join('، ') || unavailable,
    day: render('day'),
    agreed: render('agreed'),
    discount: render('discount'),
  };
}

export function reservationGeneralDetailGroups(
  intake: ReservationFormIntake,
  request: RequestView,
  references: ReservationFormReferences = {},
  customer?: CustomerDetail,
  countryName?: string,
  sensitiveContact = false,
): Group[] {
  const snapshot = intake.snapshot;
  const contract = intake.contractDetails;
  const buyer = contract?.buyerContact;
  const nonempty = (...values: (string | null | undefined)[]) =>
    values.find((value) => value?.trim());
  const amount = (value: string, currency: string) =>
    `${formatSalesMoney(value)} ${currencySymbol(currency)}`;
  const canonicalPrices = (key: 'amount' | 'discount') =>
    contract?.totals
      .map((total) => amount(total[key], total.currencyCode))
      .join(' · ');
  const debt = (rial: boolean) => {
    const totals = contract?.totals.filter(
      (total) => (total.currencyCode === 'IRR') === rial,
    );
    if (!totals?.length) return unavailable;
    if (totals.some((total) => total.outstanding === null))
      return 'نیازمند مجوز مشاهده مالی';
    return totals
      .map((total) => amount(total.outstanding!, total.currencyCode))
      .join(' · ');
  };
  const workflow = intake.workflow;
  const form = reservationFormData(intake, references);
  const hotel = snapshot.hotelSelection;
  const flights = salesContractFlights(
    snapshot.serviceSelections,
    snapshot.ticketSelections ?? [],
  );
  const outbound = flights.find((item) => item.direction === 'OUTBOUND');
  const returning = flights.find((item) => item.direction === 'RETURN');
  const serviceCalendar = (
    clientKey: string | undefined,
    fallback: ServiceCalendar,
  ): ServiceCalendar => {
    const recorded = snapshot.serviceSelections.find(
      (service) => service.clientKey === clientKey,
    )?.metadata?.dateCalendarSystem;
    return recorded === 'gregorian' || recorded === 'persian'
      ? recorded
      : fallback;
  };
  const hotelCalendar = serviceCalendar(hotel?.serviceClientKey, 'gregorian');
  const outboundCalendar = serviceCalendar(
    outbound?.serviceClientKey,
    'persian',
  );
  const returnCalendar = serviceCalendar(
    returning?.serviceClientKey,
    'persian',
  );
  const metadata = snapshot.serviceSelections.map(
    (service) => service.metadata,
  );
  const meta = (key: string) =>
    metadata.find((item) => typeof item?.[key] === 'string')?.[key];
  const contacts = (type: 'phone' | 'email') =>
    customer?.contacts.filter((contact) => contact.type === type) ?? [];
  const contactValue = (contact: CustomerDetail['contacts'][number]) =>
    sensitiveContact && contact.value ? contact.value : contact.maskedValue;
  const phones = contacts('phone');
  const emails = contacts('email');
  const primaryPhone = phones.find((contact) => contact.isPrimary) ?? phones[0];
  const otherPhones = phones.filter(
    (contact) => contact.id !== primaryPhone?.id,
  );
  const prices = priceSummary(intake);
  const roomSummary = hotel?.rooms?.length
    ? hotel.rooms
        .map(
          (room) =>
            `اتاق ${room.ordinal}: ${salesRoomDisplayName(room)} · بزرگسال ${room.adults} · سن کودکان ${room.childAges.join('، ') || '—'}`,
        )
        .join(' / ')
    : [
        `کل ${form.rooms}`,
        `DBL ${form.double}`,
        `SGL ${form.single}`,
        `EXT ${form.extra}`,
      ].join(' · ');
  return [
    {
      title: 'طرف قرارداد',
      fields: [
        [
          'نام طرف قرارداد',
          text(
            nonempty(
              contract?.customerName,
              intake.contractPartyName,
              customer?.displayName,
              request.customerName,
            ),
          ),
        ],
        [
          'نوع پرونده',
          customer?.kind === 'organization'
            ? 'سازمانی'
            : customer?.kind === 'person'
              ? 'شخص حقیقی'
              : unavailable,
        ],
        [
          'شماره تماس اصلی',
          nonempty(
            buyer?.phone,
            primaryPhone
              ? contactValue(primaryPhone)
              : customer?.maskedPrimaryContact,
          ) ?? unavailable,
        ],
        [
          'سایر شماره‌ها',
          [buyer?.landline, ...otherPhones.map(contactValue)]
            .filter(Boolean)
            .filter((value, index, values) => values.indexOf(value) === index)
            .join('، ') || unavailable,
        ],
        ['کد پستی', text(buyer?.postalCode)],
        ['ایمیل', emails.map(contactValue).join('، ') || unavailable],
        [
          'آدرس ثبت‌شده',
          nonempty(
            buyer?.address,
            customer?.addresses.map((address) => address.label).join('، '),
          ) ?? unavailable,
        ],
        [
          'وضعیت پرونده',
          customer?.status === 'active'
            ? 'فعال'
            : customer?.status === 'inactive'
              ? 'غیرفعال'
              : unavailable,
        ],
      ],
    },
    {
      title: 'مشخصات قرارداد',
      fields: [
        ['شماره قرارداد', snapshot.contractNumber],
        ['تاریخ ثبت', dateTime(snapshot.createdAt)],
        ['شعبه', request.branchName],
        ['فروشنده', request.salesCounter],
        ['وضعیت', statusLabels[request.status]],
        ['آخرین اصلاح عملیاتی', date(request.correctedAt)],
      ],
    },
    {
      title: 'مسیر و خدمات',
      fields: [
        ['کشور', text(countryName)],
        [
          'شهر مبدأ',
          text(contract ? references[contract.originId]?.name : undefined),
        ],
        [
          'شهر / مقصد',
          nonempty(
            contract ? references[contract.destinationId]?.name : undefined,
            form.destination === '-' ? undefined : form.destination,
            request.destination,
          ) ?? unavailable,
        ],
        [
          'تاریخ رفت',
          date(
            outbound?.departureAt ?? hotel?.checkInDate,
            outbound ? outboundCalendar : hotelCalendar,
          ),
        ],
        [
          'تاریخ برگشت',
          date(
            returning?.departureAt ?? hotel?.checkOutDate,
            returning ? returnCalendar : hotelCalendar,
          ),
        ],
        [
          'خدمات',
          snapshot.serviceSelections
            .map((service) => service.titleSnapshot)
            .join('، ') || unavailable,
        ],
        [
          'کارگزار',
          text(
            meta('supplierName') ??
              workflow.sentSupplierFormSettings?.text.broker,
          ),
        ],
        ['خریدار / مسئول رزرو', request.assignee ?? 'تخصیص‌نیافته'],
        [
          'ترانسفر',
          snapshot.serviceSelections.some(
            (service) => service.kind === 'TRANSFER',
          )
            ? 'دارد'
            : 'ندارد',
        ],
        ['راهنما', text(meta('tourLeader'))],
        ['وقت سفارت', text(meta('embassyAppointment'))],
      ],
    },
    {
      title: 'هتل و اتاق‌ها',
      fields: [
        ['نام هتل', form.hotel],
        ['درجه', form.stars],
        ['سرویس هتل', form.meal],
        ['نوع اتاق', form.roomType],
        ['ورود هتل', date(hotel?.checkInDate, hotelCalendar)],
        ['خروج هتل', date(hotel?.checkOutDate, hotelCalendar)],
        ['تعداد و ترکیب اتاق‌ها', roomSummary],
        ['تعداد مسافران', form.passengers.length.toLocaleString('fa-IR')],
        [
          'رده سنی',
          `ADL ${form.adults} · CHD ${form.children} · INF ${form.infants}`,
        ],
        ['توضیح اتاق', text(request.hotelNotes ?? meta('roomNotes'))],
      ],
    },
    ...reservationHotelStays(snapshot)
      .slice(1)
      .map((stay): Group => ({
        title: `اقامت ${stay.ordinal}`,
        fields: [
          ['نام هتل', text(stay.hotel.hotelNameSnapshot)],
          ['شهر / مقصد', text(references[stay.hotel.cityId]?.name)],
          [
            'سرویس هتل',
            text(
              reservationHotelMeal(
                stay.hotel,
                references,
                reservationPublishedMeal(
                  snapshot.serviceSelections,
                  stay.ordinal,
                ),
              ),
            ),
          ],
          ['ورود هتل', date(stay.hotel.checkInDate, hotelCalendar)],
          ['خروج هتل', date(stay.hotel.checkOutDate, hotelCalendar)],
          [
            'تعداد و ترکیب اتاق‌ها',
            stay.hotel.rooms?.length
              ? stay.hotel.rooms
                  .map(
                    (room) =>
                      `اتاق ${room.ordinal}: ${salesRoomDisplayName(room)} · بزرگسال ${room.adults} · سن کودکان ${room.childAges.join('، ') || '—'}`,
                  )
                  .join(' / ')
              : String(stay.hotel.roomCount),
          ],
        ],
      })),
    {
      title: 'پرواز',
      fields: [
        [
          'پرواز رفت',
          outbound
            ? `${outbound.carrierNameSnapshot} · ${outbound.serviceNumberSnapshot}`
            : unavailable,
        ],
        ['زمان رفت', dateTime(outbound?.departureAt, outboundCalendar)],
        [
          'پرواز برگشت',
          returning
            ? `${returning.carrierNameSnapshot} · ${returning.serviceNumberSnapshot}`
            : unavailable,
        ],
        ['زمان برگشت', dateTime(returning?.departureAt, returnCalendar)],
        ['توضیح پرواز', text(meta('flightNotes'))],
      ],
    },
    {
      title: 'مبالغ ثبت‌شده',
      fields: [
        [
          'ارزها',
          contract?.totals.map((total) => total.currencyCode).join('، ') ||
            prices.currencies,
        ],
        [
          'قیمت روز خدمات',
          prices.day !== unavailable
            ? prices.day
            : contract?.totals
                .map((total) =>
                  amount(
                    moneyDecimal(
                      moneyUnits(total.amount) + moneyUnits(total.discount),
                    ),
                    total.currencyCode,
                  ),
                )
                .join(' · ') || unavailable,
        ],
        ['مبلغ توافقی خدمات', canonicalPrices('amount') || prices.agreed],
        [
          'تخفیف / اختلاف توافق',
          canonicalPrices('discount') || prices.discount,
        ],
        ['بدهکار ریالی', debt(true)],
        ['بدهکار ارزی', debt(false)],
        ['نرخ ارز', 'در اطلاعات ارسالی به رزرواسیون موجود نیست'],
      ],
    },
    {
      title: 'توضیحات و وضعیت عملیات',
      fields: [
        ['توضیح فروشنده', text(meta('reservationNote'))],
        ['سایر توضیحات', text(meta('notes'))],
        [
          'ارسال به کارگزار',
          ['REQUESTED', 'CONFIRMED'].includes(workflow.supplierStatus)
            ? 'انجام شده'
            : 'انجام نشده',
        ],
        ['واچر هتل', workflow.voucherIssued ? 'صادر شده' : 'صادر نشده'],
        [
          'بیمه',
          workflow.insuranceIssued
            ? `صادر شده · ${workflow.insuranceReference}`
            : 'صادر نشده',
        ],
      ],
    },
  ];
}

function LoadedDetails({
  intake,
  request,
  finance = false,
}: {
  intake: ReservationFormIntake;
  request: RequestView;
  finance?: boolean;
}) {
  const refs = useReservationFormReferences(intake, true, undefined, finance);
  const [customer, setCustomer] = useState<CustomerDetail>();
  const [sensitiveContact, setSensitiveContact] = useState(false);
  const [country, setCountry] = useState('');
  const customerRequest = useRef<
    | {
        customerId: string;
        promise: ReturnType<typeof loadReservationContractParty>;
      }
    | undefined
  >(undefined);
  useEffect(() => {
    let active = true;
    if (customerRequest.current?.customerId !== intake.snapshot.customerId)
      customerRequest.current = {
        customerId: intake.snapshot.customerId,
        promise: loadReservationContractParty(intake.snapshot.customerId),
      };
    void customerRequest.current.promise
      .then((result) => {
        if (active) {
          setCustomer(result.customer);
          setSensitiveContact(result.sensitive);
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [intake.snapshot.customerId]);
  const city =
    refs.references[
      intake.contractDetails?.destinationId ??
        intake.snapshot.hotelSelection?.cityId ??
        ''
    ];
  const countryId = city?.attributes.countryId;
  useEffect(() => {
    if (typeof countryId !== 'string') return;
    let active = true;
    void masterDataApi
      .detail('countries', countryId, finance ? 'finance' : 'reservations')
      .then(({ data }) => {
        if (active) setCountry(text(data.attributes.englishName || data.name));
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [countryId, finance]);
  const groups = reservationGeneralDetailGroups(
    intake,
    request,
    refs.references,
    customer,
    country,
    sensitiveContact,
  );
  return (
    <div className={styles.groups}>
      {groups.map((group) => (
        <section key={group.title} className={styles.group}>
          <h3>{group.title}</h3>
          <dl>
            {group.fields.map(([label, value]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
        </section>
      ))}
    </div>
  );
}

export function ReservationGeneralDetails({
  request,
  finance = false,
}: {
  request: RequestView;
  finance?: boolean;
}) {
  const [intake, setIntake] = useState<ReservationFormIntake>();
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    if (finance) {
      void travelRequest<{ data: ReservationFormIntake }>(
        `reservations/requests/${request.id}/finance-general-details`,
      )
        .then((r) => {
          if (active) setIntake(r.data);
        })
        .catch((e) => {
          if (active)
            setError(
              e instanceof Error ? e.message : 'دریافت مشخصات ناموفق بود.',
            );
        });
      return () => {
        active = false;
      };
    }
    void Promise.all([
      travelRequest<{ data: ReservationFormIntake }>(
        `reservations/requests/${request.id}/workflow`,
      ),
      travelRequest<{ data: ReservationContractDetailsV1 }>(
        `reservations/requests/${request.id}/general-details`,
      ),
    ])
      .then(([workflow, details]) => {
        if (active)
          setIntake({ ...workflow.data, contractDetails: details.data });
      })
      .catch((reason) => {
        if (active)
          setError(
            reason instanceof Error
              ? reason.message
              : 'دریافت مشخصات ناموفق بود.',
          );
      });
    return () => {
      active = false;
    };
  }, [request.id, finance]);
  if (error) return <p role="alert">{error}</p>;
  if (!intake) return <p role="status">در حال دریافت مشخصات کامل قرارداد…</p>;
  return <LoadedDetails intake={intake} request={request} finance={finance} />;
}
