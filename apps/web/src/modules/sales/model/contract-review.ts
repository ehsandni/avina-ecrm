import {
  contractPassengerFares,
  matchingPublishedRooms,
  moneyDecimal,
  moneyUnits,
  type SalesContractOutputV1,
  type SalesContractCreateRequest,
  type PackagePublishedSaleV1,
} from '@nora/contracts';
import {
  salesPayload,
  salesPassengerAgeLabel,
  type SalesFormState,
} from './sales-form';

export interface PublishedPackageCatalog {
  tourDepartureId: string;
  rates: readonly PackagePublishedSaleV1[];
}

function previewPassengerFares(
  quote: SalesFormState['packageSaleQuote'],
  payload: SalesContractCreateRequest,
  catalog?: PublishedPackageCatalog,
) {
  const hotel = payload.hotelSelection;
  if (
    !quote ||
    catalog?.tourDepartureId !== quote.tourDepartureId ||
    !hotel?.rooms
  )
    return undefined;
  const stays = [hotel, ...(hotel.additionalStays ?? [])];
  const selected = hotel.rooms.map((room, index) =>
    matchingPublishedRooms(catalog.rates, {
      ...room,
      hotelId: hotel.hotelId,
      checkIn: hotel.checkInDate,
      checkOut: hotel.checkOutDate,
    }).find(
      (rate) =>
        rate.publicationId === quote.items[index]?.publicationId &&
        rate.roomCode === quote.items[index]?.roomCode &&
        (rate.stays
          ? rate.stays.length === stays.length &&
            rate.stays.every(
              (stay, i) =>
                stay.hotelId === stays[i]?.hotelId &&
                stay.checkIn === stays[i]?.checkInDate &&
                stay.checkOut === stays[i]?.checkOutDate &&
                stay.roomTypeId === stays[i]?.rooms?.[index]?.roomTypeId,
            )
          : stays.length === 1),
    ),
  );
  if (selected.some((rate) => rate === undefined)) return undefined;
  return contractPassengerFares(
    payload,
    selected.filter((rate) => rate !== undefined),
    catalog.rates,
  );
}

/** Read-only projection of the exact submit payload; never allocates a contract number. */
export function contractReviewOutput(
  state: SalesFormState,
  company: SalesContractOutputV1['company'],
  now: string,
  catalog?: PublishedPackageCatalog,
): SalesContractOutputV1 {
  const payload = salesPayload(state);
  const fares = previewPassengerFares(state.packageSaleQuote, payload, catalog);
  const totals = new Map<string, bigint>();
  for (const price of payload.priceComponents)
    totals.set(
      price.currencyCode,
      (totals.get(price.currencyCode) ?? 0n) +
        moneyUnits(price.amount) * (price.type === 'DISCOUNT' ? -1n : 1n),
    );
  return {
    version: 1,
    generatedAt: now,
    company,
    ownerName: null,
    customer: {
      kind: state.customerKind ?? 'person',
      address: payload.buyerContact?.address ?? null,
      phone: payload.buyerContact?.phone ?? null,
      landline: payload.buyerContact?.landline ?? null,
      postalCode: payload.buyerContact?.postalCode ?? null,
    },
    contract: {
      id: '',
      contractNumber: 'پیش‌نمایش؛ ثبت نشده',
      customerId: payload.customerId,
      customerNameSnapshot: payload.buyerContact?.name || state.customerName,
      passengerNames: payload.passengers.map((p) => p.displayNameSnapshot),
      ownerUserId: '',
      assignedUserId: payload.assignedUserId ?? null,
      branchId: '',
      originId: payload.originId,
      destinationId: payload.destinationId,
      departureDate: payload.departureDate,
      returnNotBefore: payload.returnNotBefore ?? null,
      services: [...new Set(payload.services.map((s) => s.kind))],
      status: 'DRAFT',
      settlementStatus: 'UNPAID',
      reservationStatus: 'NOT_SENT',
      balances: [...totals].map(([currencyCode, amount]) => ({
        currencyCode,
        amount: moneyDecimal(amount),
        confirmedPaid: '0',
        pendingFinance: '0',
        outstanding: moneyDecimal(amount),
      })),
      version: 0,
      createdAt: now,
      updatedAt: now,
      tripType: payload.tripType,
      payerCustomerId: payload.payerCustomerId ?? payload.customerId,
      servicesDetail: fares
        ? payload.services.map((service) =>
            service.metadata?.packagePublishedSale
              ? {
                  ...service,
                  metadata: {
                    ...service.metadata,
                    publishedPassengerFaresV1: JSON.stringify(fares),
                  },
                }
              : service,
          )
        : payload.services,
      passengersDetail: payload.passengers.map((p, i) => ({
        ...p,
        id: 'preview-' + i,
        ageCategory:
          p.ageCategory ??
          (salesPassengerAgeLabel(p.birthDate ?? '', payload.departureDate) ===
          'نوزاد'
            ? 'INF'
            : salesPassengerAgeLabel(
                  p.birthDate ?? '',
                  payload.departureDate,
                ) === 'کودک'
              ? 'CHD'
              : 'ADT'),
      })),
      ticketSelections: payload.ticketSelections ?? [],
      hotelSelection: payload.hotelSelection ?? null,
      priceComponents: payload.priceComponents,
      payments: [],
      fxSnapshot: payload.fxSnapshot,
      pricingNotes: payload.pricingNotes ?? null,
      buyerContact: payload.buyerContact ?? null,
      paymentTerms: payload.paymentTerms ?? null,
    },
  };
}
