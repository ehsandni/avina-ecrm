import { FinanceContractWorkflow } from '../finance/operations/contract-workflow.service';
import { recordFloatingPassengerPurchase } from './record-floating-passenger-purchase';
import { floatingPassengerPurchaseGroups } from './floating-passenger-purchase';
import { assertFloatingPurchaseMode } from './floating-purchase-mode';
import { CONTRACT_TOTAL_PURCHASE_KEY } from '@nora/contracts';
import { reservedCustomerRefunds } from '../finance/operations/receipt-refund-reservations.public';
import { customerPurchaseSettlement } from '../sales/customer-purchase-settlement.public';
import { MasterSalesDirectory } from '../master-data/master-sales-directory';
import { isFloatingSalesContract } from '@nora/contracts';
import { PurchaseFxService } from '../finance/purchase-fx/purchase-fx.service';
import { TicketPublicService } from '../ticket-catalog/ticket-public.service';
import { Optional } from '@nestjs/common';
import { ReservationHotelSavingsService } from './reservation-hotel-savings.service';
import { createHash, randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  hotelNights,
  reservationTransferPassengerLimit,
  hotelTransferChargeableCount,
  hotelRoomQuotationTotal,
  hotelRoomLineTotal,
  reservationHotelStays,
  reservationHotelTransferLegKeys,
  reservationHotelTransferCounts,
  scopeReservationHotel,
  legacyPurchaseGuests,
  moneyDecimal,
  moneyUnits,
  reservationServicePurchaseTotal,
  type TravelWorkflowStateV1,
  type AuthenticatedActor,
  type ReservationServicePurchaseInputV1,
  type ReservationPurchaseBatchInputV1,
  type SalesReservationRequestV1,
} from '@nora/contracts';
import { Prisma } from '@nora/database';
import { DatabaseService } from '../database/database.service';
import { MasterTravelDirectory } from '../master-data/master-travel-directory';

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function purchasableReservationService(
  snapshot: SalesReservationRequestV1,
  serviceClientKey: string,
): SalesReservationRequestV1['serviceSelections'][number] | undefined {
  if (
    serviceClientKey === CONTRACT_TOTAL_PURCHASE_KEY &&
    isFloatingSalesContract(snapshot.serviceSelections)
  )
    return {
      clientKey: CONTRACT_TOTAL_PURCHASE_KEY,
      kind: 'OTHER',
      titleSnapshot: 'خرید کل قرارداد',
    };
  const selected = snapshot.serviceSelections.find(
    ({ clientKey }) => clientKey === serviceClientKey,
  );
  if (selected) return selected;
  const ticket = snapshot.ticketSelections?.find(
    (item) => item.serviceClientKey === serviceClientKey,
  );
  if (ticket)
    return {
      clientKey: serviceClientKey,
      kind: 'FLIGHT' as const,
      referenceId: ticket.offerId,
      titleSnapshot: ticket.carrierNameSnapshot,
    };
  if (snapshot.selectedTicketOfferIds?.includes(serviceClientKey))
    return {
      clientKey: serviceClientKey,
      kind: 'FLIGHT' as const,
      referenceId: serviceClientKey,
      titleSnapshot: 'Flight',
    };
  const hotel = snapshot.hotelSelection;
  if (hotel?.serviceClientKey !== serviceClientKey) return undefined;
  return {
    clientKey: hotel.serviceClientKey,
    kind: 'HOTEL' as const,
    titleSnapshot: hotel.hotelNameSnapshot,
  } as SalesReservationRequestV1['serviceSelections'][number];
}

export function validateServicePurchase(
  input: ReservationServicePurchaseInputV1,
  allowZero = false,
  allowZeroCount = false,
) {
  if (
    !input ||
    input.version !== 1 ||
    !Number.isSafeInteger(input.expectedVersion) ||
    input.expectedVersion < 0 ||
    typeof input.serviceClientKey !== 'string' ||
    !input.serviceClientKey.trim() ||
    input.serviceClientKey.length > 160 ||
    typeof input.supplierOrganizationId !== 'string' ||
    !UUID.test(input.supplierOrganizationId) ||
    typeof input.currencyCode !== 'string' ||
    !/^[A-Z]{3}$/.test(input.currencyCode) ||
    Object.keys(input).some(
      (key) =>
        ![
          'version',
          'expectedVersion',
          'serviceClientKey',
          'supplierOrganizationId',
          'amount',
          'currencyCode',
          'passengerPrices',
          'totalPassengerPrices',
          'legacyGuestPrices',
          'coveredServiceClientKeys',
          'transferUnitAmount',
          'pricingCalculation',
          'roomPrices',
          'purchaseRateToIrr',
        ].includes(key),
    ) ||
    (input.coveredServiceClientKeys !== undefined &&
      (!Array.isArray(input.coveredServiceClientKeys) ||
        !input.coveredServiceClientKeys.length ||
        input.coveredServiceClientKeys.length > 100 ||
        input.coveredServiceClientKeys.some(
          (key) => typeof key !== 'string' || !key.trim() || key.length > 160,
        ))) ||
    (input.legacyGuestPrices !== undefined &&
      (input.passengerPrices !== undefined ||
        !Array.isArray(input.legacyGuestPrices) ||
        input.legacyGuestPrices.length === 0 ||
        input.legacyGuestPrices.length > 500 ||
        input.legacyGuestPrices.some(
          (price) =>
            !price ||
            !Number.isSafeInteger(price.guestIndex) ||
            price.guestIndex < 0 ||
            typeof price.nightlyAmount !== 'string' ||
            Object.keys(price).some(
              (key) => !['guestIndex', 'nightlyAmount'].includes(key),
            ),
        ))) ||
    (input.passengerPrices !== undefined &&
      (!Array.isArray(input.passengerPrices) ||
        input.passengerPrices.length === 0 ||
        input.passengerPrices.some(
          (price) =>
            !price ||
            !UUID.test(price.customerId) ||
            typeof price.nightlyAmount !== 'string' ||
            Object.keys(price).some(
              (key) => !['customerId', 'nightlyAmount'].includes(key),
            ),
        )))
  )
    throw new BadRequestException('اطلاعات خرید خدمت معتبر نیست.');
  try {
    const amount = moneyUnits(input.amount);
    if (amount < 0n || (!allowZero && amount === 0n)) throw new Error();
  } catch {
    throw new BadRequestException(
      allowZero
        ? 'هزینه خرید باید صفر یا بیشتر با حداکثر چهار رقم اعشار باشد.'
        : 'هزینه خرید باید مبلغی مثبت با حداکثر چهار رقم اعشار باشد.',
    );
  }
  for (const price of [
    ...(input.passengerPrices ?? []),
    ...(input.legacyGuestPrices ?? []),
  ]) {
    try {
      if (moneyUnits(price.nightlyAmount) < 0n) throw new Error();
    } catch {
      throw new BadRequestException(
        'قیمت هر شب هر مسافر باید صفر یا بیشتر باشد.',
      );
    }
  }
  if (input.pricingCalculation !== undefined) {
    const calculation = input.pricingCalculation;
    if (
      !calculation ||
      typeof calculation !== 'object' ||
      Object.keys(calculation).some(
        (key) =>
          !['baseAmount', 'factor', 'chargeablePassengerCount'].includes(key),
      ) ||
      (calculation.chargeablePassengerCount !== undefined &&
        (!Number.isSafeInteger(calculation.chargeablePassengerCount) ||
          calculation.chargeablePassengerCount < 0 ||
          (!allowZeroCount && calculation.chargeablePassengerCount === 0))) ||
      input.passengerPrices !== undefined ||
      input.legacyGuestPrices !== undefined ||
      input.transferUnitAmount !== undefined
    )
      throw new BadRequestException('فرمول خرید خدمت معتبر نیست.');
    try {
      if (
        moneyUnits(calculation.baseAmount) < 0n ||
        moneyUnits(calculation.factor) <= 0n
      )
        throw new Error();
    } catch {
      throw new BadRequestException('قیمت پایه و ضریب خرید معتبر نیست.');
    }
  }
}

export function hotelPassengerPurchase(
  snapshot: SalesReservationRequestV1,
  serviceClientKey: string,
  prices: NonNullable<ReservationServicePurchaseInputV1['passengerPrices']>,
  legacyPrices?: ReservationServicePurchaseInputV1['legacyGuestPrices'],
) {
  const hotel = snapshot.hotelSelection;
  if (!hotel || hotel.serviceClientKey !== serviceClientKey)
    throw new BadRequestException('اقامت هتل انتخاب‌شده معتبر نیست.');
  if (legacyPrices !== undefined) {
    const guests = legacyPurchaseGuests(snapshot, serviceClientKey);
    if (
      prices.length ||
      !legacyPrices.length ||
      new Set(legacyPrices.map((p) => p.guestIndex)).size !==
        legacyPrices.length ||
      legacyPrices.some(
        (p) => !guests.some((guest) => guest.guestIndex === p.guestIndex),
      )
    )
      throw new BadRequestException('اطلاعات خرید خدمت معتبر نیست.');
    let nights: number;
    try {
      nights = hotelNights(hotel.checkInDate, hotel.checkOutDate);
    } catch {
      throw new BadRequestException('تاریخ ورود و خروج هتل معتبر نیست.');
    }
    const legacyGuestPrices = legacyPrices.map((price) => {
      const guest = guests.find(
        (item) => item.guestIndex === price.guestIndex,
      )!;
      const units = moneyUnits(price.nightlyAmount);
      if (units < 0n)
        throw new BadRequestException(
          'قیمت هر شب هر مسافر باید صفر یا بیشتر باشد.',
        );
      return {
        ...guest,
        passengerName: `مسافر ${guest.guestIndex + 1}`,
        nightlyAmount: moneyDecimal(units),
        nights,
        totalAmount: moneyDecimal(units * BigInt(nights)),
      };
    });
    return {
      passengerPrices: [],
      legacyGuestPrices,
      amount: moneyDecimal(
        legacyGuestPrices.reduce(
          (sum, p) => sum + moneyUnits(p.totalAmount),
          0n,
        ),
      ),
    };
  }
  const assigned = (
    snapshot.passengerAssignments?.length
      ? snapshot.passengerAssignments.filter((passenger) =>
          passenger.serviceClientKeys.includes(serviceClientKey),
        )
      : snapshot.passengerIds.map((customerId) => ({
          customerId,
          displayNameSnapshot: customerId,
        }))
  ) as readonly {
    customerId: string;
    displayNameSnapshot?: string;
  }[];
  const unique = new Map(prices.map((price) => [price.customerId, price]));
  if (
    unique.size !== prices.length ||
    prices.length === 0 ||
    prices.some(
      (price) =>
        !assigned.some(
          (passenger) => passenger.customerId === price.customerId,
        ),
    )
  )
    throw new BadRequestException(
      'حداقل یک قیمت شبانه برای مسافران همین هتل وارد کنید؛ مسافر تکراری مجاز نیست.',
    );
  let nights: number;
  try {
    nights = hotelNights(hotel.checkInDate, hotel.checkOutDate);
  } catch {
    throw new BadRequestException('تاریخ ورود و خروج هتل معتبر نیست.');
  }
  const passengerPrices = assigned
    .filter((passenger) => unique.has(passenger.customerId))
    .map((passenger) => {
      const nightlyAmount = moneyDecimal(
        moneyUnits(unique.get(passenger.customerId)!.nightlyAmount),
      );
      return {
        customerId: passenger.customerId,
        passengerName:
          passenger.displayNameSnapshot?.trim() || passenger.customerId,
        nightlyAmount,
        nights,
        totalAmount: moneyDecimal(moneyUnits(nightlyAmount) * BigInt(nights)),
      };
    });
  return {
    passengerPrices,
    amount: moneyDecimal(
      passengerPrices.reduce(
        (sum, price) => sum + moneyUnits(price.totalAmount),
        0n,
      ),
    ),
  };
}

@Injectable()
export class ReservationServicePurchaseService {
  constructor(
    @Inject(DatabaseService) private readonly database: DatabaseService,
    @Inject(MasterTravelDirectory)
    private readonly directory: MasterTravelDirectory,
    @Optional()
    @Inject(ReservationHotelSavingsService)
    private readonly savings?: ReservationHotelSavingsService,
    @Optional()
    @Inject(TicketPublicService)
    private readonly tickets?: TicketPublicService,
    @Optional()
    @Inject(PurchaseFxService)
    private readonly purchaseFx?: PurchaseFxService,
    @Optional()
    @Inject(MasterSalesDirectory)
    private readonly salesDirectory?: MasterSalesDirectory,
    @Optional()
    @Inject(FinanceContractWorkflow)
    private readonly contractWorkflow?: FinanceContractWorkflow,
  ) {}

  private purchaseSupplier(id: string, sales: boolean) {
    if (sales) {
      if (!this.salesDirectory) throw new ForbiddenException();
      return this.salesDirectory.agencyPurchaseReference(id);
    }
    return this.directory.brokerReference(id);
  }
  /** Sales authorizes the exact contract before delegating; no IAM grant is widened. */
  private async assertPurchaseOwner(
    intake: { contractId: string; snapshot: unknown },
    actor: AuthenticatedActor,
    salesContractId?: string,
  ) {
    const snapshot = intake.snapshot as SalesReservationRequestV1;
    let floating = isFloatingSalesContract(snapshot.serviceSelections);
    if (!floating) {
      const offers = new Set([
        ...(snapshot.selectedTicketOfferIds ?? []),
        ...(snapshot.ticketSelections ?? []).map((item) => item.offerId),
        ...snapshot.serviceSelections
          .filter((item) => item.kind === 'FLIGHT' && item.referenceId)
          .map((item) => item.referenceId!),
      ]);
      for (const offerId of offers) {
        if (
          (await this.tickets?.documentSupply?.(offerId, actor.branchIds)) ===
          'FLOATING'
        ) {
          floating = true;
          break;
        }
      }
    }
    if (
      salesContractId
        ? intake.contractId !== salesContractId || !floating
        : floating
    )
      throw new ForbiddenException('مجوز ثبت خرید خدمات وجود ندارد.');
  }

  async recordBatch(
    intakeId: string,
    input: ReservationPurchaseBatchInputV1,
    actor: AuthenticatedActor,
    key?: string,
    salesContractId?: string,
  ) {
    if (
      !salesContractId &&
      (!actor.permissions.includes('reservations.read') ||
        !actor.permissions.includes('reservations.hotel_purchase.write'))
    )
      throw new ForbiddenException('مجوز ثبت خرید خدمات وجود ندارد.');
    if (!UUID.test(intakeId) || !key?.trim() || key.length > 140)
      throw new BadRequestException('شناسه درخواست و کلید ثبت معتبر لازم است.');
    if (
      input?.version !== 1 ||
      !Number.isSafeInteger(input.expectedVersion) ||
      input.expectedVersion < 0 ||
      !Array.isArray(input.purchases) ||
      input.purchases.length < 1 ||
      input.purchases.length > 100 ||
      Object.keys(input).some(
        (field) =>
          ![
            'version',
            'expectedVersion',
            'purchases',
            'hotelStayKey',
            'hotelTransferCounts',
            'hotelTransferRoundTrip',
            'supplierFormVersion',
          ].includes(field),
      )
    )
      throw new BadRequestException('درخواست خرید قرارداد معتبر نیست.');
    const intake = await this.database.client.reservationIntake.findUnique({
      where: { id: intakeId },
    });
    if (!intake || !actor.branchIds.includes(intake.branchId))
      throw new NotFoundException('درخواست رزرواسیون در دسترس نیست.');
    await this.assertPurchaseOwner(intake, actor, salesContractId);
    let snapshot = intake.snapshot as unknown as SalesReservationRequestV1;
    const formRevision =
      input.hotelStayKey !== undefined
        ? await this.database.client.reservationWorkflowRevision.findFirst({
            where: { intakeId },
            orderBy: { version: 'desc' },
          })
        : null;
    const formState = formRevision?.state as unknown as
      TravelWorkflowStateV1 | undefined;
    if (formState?.outputSourceSnapshot)
      snapshot = formState.outputSourceSnapshot;
    const bookedTransferLimit = reservationTransferPassengerLimit(
      snapshot,
      input.hotelStayKey,
    );
    const stay =
      input.hotelStayKey !== undefined
        ? reservationHotelStays(snapshot).find(
            (stay) => stay.key === input.hotelStayKey,
          )
        : undefined;
    if (input.hotelStayKey !== undefined && !stay)
      throw new BadRequestException('اقامت هتل انتخاب‌شده معتبر نیست.');
    if (stay) {
      if (
        !Number.isSafeInteger(input.supplierFormVersion) ||
        input.supplierFormVersion! < 0
      )
        throw new BadRequestException(
          'اطلاعات هم‌زمان تغییر کرده است؛ دوباره بارگذاری کنید.',
        );
      const replay =
        await this.database.client.reservationServicePurchase.findUnique({
          where: {
            actorUserId_idempotencyKey: {
              actorUserId: actor.userId,
              idempotencyKey: key + ':0',
            },
          },
        });
      if (replay) {
        const fingerprint = createHash('sha256')
          .update(JSON.stringify({ intakeId, ...input }))
          .digest('hex');
        if (replay.fingerprint !== fingerprint)
          throw new ConflictException(
            'کلید ثبت قبلاً برای اطلاعات دیگری استفاده شده است.',
          );
        return { version: 1 as const, data: { batchId: replay.batchId } };
      }
      const revision = formRevision;
      if ((revision?.version ?? 0) !== input.supplierFormVersion)
        throw new ConflictException(
          'اطلاعات هم‌زمان تغییر کرده است؛ دوباره بارگذاری کنید.',
        );
      const state = revision?.state as unknown as
        TravelWorkflowStateV1 | undefined;
      const settings =
        state?.hotelSupplierForms?.[stay.key]?.settings ??
        (stay.ordinal === 1 ? state?.supplierFormSettings : undefined);
      if (settings) {
        if (settings.rooms?.length)
          stay.hotel = {
            ...stay.hotel,
            rooms: settings.rooms.map((room) => ({
              ...room,
              roomTypeId:
                stay.hotel.rooms?.find(
                  (original) => original.ordinal === room.ordinal,
                )?.roomTypeId ?? stay.hotel.roomTypeId,
            })),
          };
        stay.hotel = {
          ...stay.hotel,
          checkInDate: settings.text.checkIn || stay.hotel.checkInDate,
          checkOutDate: settings.text.checkOut || stay.hotel.checkOutDate,
        };
      }
    }
    const scopedTransferKeys = stay
      ? reservationHotelTransferLegKeys(snapshot, stay.key)
      : [];
    if (stay) {
      snapshot = scopeReservationHotel(snapshot, stay.key);
      snapshot = {
        ...snapshot,
        hotelSelection: {
          ...stay.hotel,
          serviceClientKey: stay.key,
          additionalStays: [],
        },
      };
      snapshot = {
        ...snapshot,
        serviceSelections: [
          ...snapshot.serviceSelections.filter(
            (service) => service.kind !== 'TRANSFER',
          ),
          ...scopedTransferKeys.map((clientKey) => ({
            clientKey,
            kind: 'TRANSFER' as const,
            titleSnapshot: 'Transfer · ' + stay.hotel.hotelNameSnapshot,
          })),
        ],
      };
    }
    if (
      input.hotelTransferRoundTrip !== undefined &&
      typeof input.hotelTransferRoundTrip !== 'boolean'
    )
      throw new BadRequestException('اطلاعات خرید خدمت معتبر نیست.');
    if (input.hotelTransferRoundTrip && (!stay || input.purchases.length !== 2))
      throw new BadRequestException('اطلاعات خرید خدمت معتبر نیست.');
    if (stay) {
      const counts = input.hotelTransferCounts;
      const limit = bookedTransferLimit;
      if (
        !counts ||
        (input.hotelTransferRoundTrip &&
          counts.outbound !== counts.returning) ||
        Object.keys(counts).some(
          (key) => !['outbound', 'returning'].includes(key),
        ) ||
        [counts.outbound, counts.returning].some(
          (count) => !Number.isSafeInteger(count) || count < 0 || count > limit,
        )
      )
        throw new BadRequestException(
          'قیمت یا تعداد نفرات ترانسفر یا فرمول هتل معتبر نیست.',
        );
    } else if (input.hotelTransferCounts !== undefined)
      throw new BadRequestException('اطلاعات خرید خدمت معتبر نیست.');
    const hotelKey = snapshot.hotelSelection?.serviceClientKey;
    const transferKeys = snapshot.serviceSelections
      .filter((service) => service.kind === 'TRANSFER')
      .map((service) => service.clientKey);
    const expectedKeys = [hotelKey, ...transferKeys].filter(
      (value): value is string => Boolean(value),
    );
    const rows = (
      input.purchases as ReservationPurchaseBatchInputV1['purchases']
    ).map((purchase) => {
      const legacyCombined =
        !!stay &&
        scopedTransferKeys.length === 2 &&
        scopedTransferKeys[0]!.startsWith('hotel-transfer:') &&
        purchase.serviceClientKey === scopedTransferKeys[0] &&
        purchase.coveredServiceClientKeys?.length === 1 &&
        input.purchases.filter((row) => row.serviceClientKey !== stay.key)
          .length === 1;
      const full = {
        ...purchase,
        ...(legacyCombined
          ? { coveredServiceClientKeys: scopedTransferKeys }
          : {}),
        version: 1 as const,
        expectedVersion: input.expectedVersion,
      };
      if (full.totalPassengerPrices !== undefined)
        throw new BadRequestException(
          'خرید مسافری از مسیر خرید کل ثبت می‌شود.',
        );
      validateServicePurchase(full, true, Boolean(stay));
      return full;
    });
    const covered = rows.flatMap((row) => row.coveredServiceClientKeys ?? []);
    if (
      !expectedKeys.length ||
      covered.length !== expectedKeys.length ||
      new Set(covered).size !== covered.length ||
      expectedKeys.some((serviceKey) => !covered.includes(serviceKey)) ||
      rows.some(
        (row) => !row.coveredServiceClientKeys?.includes(row.serviceClientKey),
      ) ||
      rows.filter((row) => row.serviceClientKey === hotelKey).length !==
        Number(Boolean(hotelKey)) ||
      rows.some((row) =>
        row.coveredServiceClientKeys?.some((key: string) =>
          row.serviceClientKey === hotelKey
            ? key !== hotelKey
            : !transferKeys.includes(key),
        ),
      )
    )
      throw new BadRequestException(
        'خدمات خرید باید دقیقاً با هتل و ترانسفرهای قرارداد منطبق باشند.',
      );
    const prepared = await Promise.all(
      rows.map(async (row) => {
        const service = purchasableReservationService(
          snapshot,
          row.serviceClientKey,
        );
        if (!service || !['HOTEL', 'TRANSFER'].includes(service.kind))
          throw new BadRequestException('خدمت خرید متعلق به قرارداد نیست.');
        const [broker] = await Promise.all([
          this.purchaseSupplier(row.supplierOrganizationId, !!salesContractId),
          this.directory.currencyReference(row.currencyCode),
        ]);
        let amount: string;
        let passengerPrices: Prisma.InputJsonValue | undefined;
        if (row.roomPrices !== undefined) {
          if (
            !stay ||
            service.kind !== 'HOTEL' ||
            row.pricingCalculation ||
            row.passengerPrices ||
            row.legacyGuestPrices ||
            row.transferUnitAmount
          )
            throw new BadRequestException('اطلاعات خرید خدمت معتبر نیست.');
          try {
            const rooms = snapshot.hotelSelection?.rooms ?? [];
            amount = hotelRoomQuotationTotal(
              row.roomPrices,
              hotelNights(stay.hotel.checkInDate, stay.hotel.checkOutDate),
              rooms.map((room) => room.ordinal),
            );
            passengerPrices = {
              roomPrices: row.roomPrices.map((room) => ({ ...room })),
              hotelStayKey: stay.key,
              roomPurchase: {
                checkInDate: stay.hotel.checkInDate,
                checkOutDate: stay.hotel.checkOutDate,
                nights: hotelNights(
                  stay.hotel.checkInDate,
                  stay.hotel.checkOutDate,
                ),
                supplierFormVersion: input.supplierFormVersion!,
                rooms: row.roomPrices.map((room) => ({
                  ...room,
                  roomTypeNameSnapshot: rooms.find(
                    (saved) => saved.ordinal === room.roomOrdinal,
                  )!.roomTypeNameSnapshot,
                  totalAmount: hotelRoomLineTotal(
                    room,
                    hotelNights(
                      stay.hotel.checkInDate,
                      stay.hotel.checkOutDate,
                    ),
                  ),
                })),
              },
            };
          } catch {
            throw new BadRequestException('اطلاعات خرید خدمت معتبر نیست.');
          }
        } else if (row.pricingCalculation) {
          if (
            service.kind === 'HOTEL' &&
            (row.coveredServiceClientKeys?.length !== 1 ||
              row.pricingCalculation.chargeablePassengerCount !== undefined)
          )
            throw new BadRequestException('خدمات فرمول خرید معتبر نیست.');
          try {
            const count =
              service.kind === 'TRANSFER'
                ? (row.pricingCalculation.chargeablePassengerCount ??
                  Number(row.pricingCalculation.factor))
                : undefined;
            if (
              count !== undefined &&
              (!Number.isSafeInteger(count) ||
                count < 0 ||
                (!stay && count === 0))
            )
              throw new Error();
            if (
              stay &&
              service.kind === 'TRANSFER' &&
              count !==
                hotelTransferChargeableCount(
                  reservationHotelTransferCounts(
                    snapshot,
                    stay.key,
                    row.coveredServiceClientKeys ?? [],
                    input.hotelTransferCounts!,
                  ),
                  input.hotelTransferRoundTrip,
                )
            )
              throw new Error();
            const nights =
              service.kind === 'HOTEL'
                ? hotelNights(
                    snapshot.hotelSelection?.checkInDate ?? '',
                    snapshot.hotelSelection?.checkOutDate ?? '',
                  )
                : 1;
            if (
              stay &&
              service.kind === 'TRANSFER' &&
              (count ?? 0) >
                (stay.hotel.rooms ?? []).reduce(
                  (sum, room) =>
                    sum +
                    room.adults +
                    room.childAges.filter((age) => age >= 2).length,
                  0,
                ) *
                  2
            )
              throw new Error();
            amount =
              count === 0
                ? '0'
                : reservationServicePurchaseTotal(
                    row.pricingCalculation.baseAmount,
                    count !== undefined
                      ? String(count)
                      : row.pricingCalculation.factor,
                    nights,
                  );
            passengerPrices = {
              ...(stay && service.kind === 'TRANSFER'
                ? {
                    hotelTransferRoundTrip:
                      input.hotelTransferRoundTrip ?? false,
                    hotelTransferCounts: reservationHotelTransferCounts(
                      snapshot,
                      stay.key,
                      row.coveredServiceClientKeys ?? [],
                      input.hotelTransferCounts!,
                    ),
                    hotelStayKey: stay.key,
                  }
                : {}),
              calculation: {
                ...row.pricingCalculation,
                ...(count !== undefined
                  ? { chargeablePassengerCount: count, factor: String(count) }
                  : {}),
                nights,
                totalAmount: amount,
              },
            };
          } catch {
            throw new BadRequestException(
              'قیمت یا تعداد نفرات ترانسفر یا فرمول هتل معتبر نیست.',
            );
          }
        } else if (service.kind === 'HOTEL') {
          if (
            row.coveredServiceClientKeys?.length !== 1 ||
            row.transferUnitAmount
          )
            throw new BadRequestException('ردیف خرید هتل معتبر نیست.');
          const pricing = hotelPassengerPurchase(
            snapshot,
            row.serviceClientKey,
            row.passengerPrices ?? [],
            row.legacyGuestPrices,
          );
          amount = pricing.amount;
          passengerPrices = pricing.legacyGuestPrices
            ? ({
                legacyGuests: pricing.legacyGuestPrices,
              } as Prisma.InputJsonValue)
            : (pricing.passengerPrices as Prisma.InputJsonValue);
        } else {
          if (
            row.passengerPrices ||
            row.legacyGuestPrices ||
            row.coveredServiceClientKeys?.length !== transferKeys.length ||
            transferKeys.some(
              (serviceKey) =>
                !row.coveredServiceClientKeys?.includes(serviceKey),
            ) ||
            typeof row.transferUnitAmount !== 'string'
          )
            throw new BadRequestException('ردیف خرید ترانسفر معتبر نیست.');
          const passengers = snapshot.passengerAssignments?.length
            ? snapshot.passengerAssignments.filter((passenger) =>
                passenger.serviceClientKeys.some((serviceKey) =>
                  transferKeys.includes(serviceKey),
                ),
              )
            : snapshot.passengerIds.map((customerId) => ({
                customerId,
                displayNameSnapshot: customerId,
              }));
          if (!passengers.length)
            throw new BadRequestException(
              'مسافر ترانسفر در قرارداد ثبت نشده است.',
            );
          let unit: bigint;
          try {
            unit = moneyUnits(row.transferUnitAmount);
            if (unit < 0n) throw new Error();
          } catch {
            throw new BadRequestException('قیمت ترانسفر هر مسافر معتبر نیست.');
          }
          amount = moneyDecimal(unit * BigInt(passengers.length));
          passengerPrices = passengers.map((passenger) => ({
            customerId: passenger.customerId,
            passengerName:
              passenger.displayNameSnapshot || passenger.customerId,
            unitAmount: moneyDecimal(unit),
            totalAmount: moneyDecimal(unit),
          }));
        }
        if (stay && service.kind === 'HOTEL' && !row.roomPrices)
          throw new BadRequestException('اطلاعات خرید خدمت معتبر نیست.');
        if (moneyUnits(row.amount) !== moneyUnits(amount))
          throw new BadRequestException(
            'مبلغ کل خرید با محاسبهٔ خدمت یکسان نیست.',
          );
        if (service.kind === 'HOTEL' && this.savings && !stay) {
          const hotelSavings = await this.savings.quote(
            snapshot,
            intake.branchId,
            row.currencyCode,
            actor,
            amount,
          );
          passengerPrices = {
            ...(Array.isArray(passengerPrices)
              ? { passengers: passengerPrices }
              : (passengerPrices as object)),
            hotelSavings,
          } as unknown as Prisma.InputJsonValue;
        }
        return { row, service, broker, amount, passengerPrices };
      }),
    );
    const fingerprint = createHash('sha256')
      .update(JSON.stringify({ intakeId, ...input }))
      .digest('hex');
    const firstKey = `${key}:0`;
    const unique = {
      actorUserId_idempotencyKey: {
        actorUserId: actor.userId,
        idempotencyKey: firstKey,
      },
    };
    const replay =
      await this.database.client.reservationServicePurchase.findUnique({
        where: unique,
      });
    if (replay) {
      if (replay.fingerprint !== fingerprint)
        throw new ConflictException(
          'کلید ثبت قبلاً برای اطلاعات دیگری استفاده شده است.',
        );
      return { version: 1 as const, data: { batchId: replay.batchId } };
    }
    try {
      return await this.database.client.$transaction(async (tx) => {
        await this.contractWorkflow?.assertOperation(
          tx,
          intake.contractId,
          'RESERVATION',
          actor,
        );
        if (salesContractId)
          await assertFloatingPurchaseMode(
            tx,
            intake.contractId,
            intake.branchId,
            false,
          );
        await tx.$queryRaw(
          Prisma.sql`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended(${intakeId}, 0))`,
        );
        if (stay) {
          const revision = await tx.reservationWorkflowRevision.findFirst({
            where: { intakeId },
            orderBy: { version: 'desc' },
          });
          if ((revision?.version ?? 0) !== input.supplierFormVersion)
            throw new ConflictException(
              'اطلاعات هم‌زمان تغییر کرده است؛ دوباره بارگذاری کنید.',
            );
        }
        const updated = await tx.reservationIntake.updateMany({
          where: {
            id: intakeId,
            branchId: { in: actor.branchIds },
            purchaseVersion: input.expectedVersion,
          },
          data: { purchaseVersion: { increment: prepared.length } },
        });
        if (updated.count !== 1)
          throw new ConflictException(
            'خرید قرارداد هم‌زمان تغییر کرده است؛ اطلاعات را تازه کنید.',
          );
        const batchId = randomUUID();
        for (const [index, item] of prepared.entries()) {
          const purchase = await tx.reservationServicePurchase.create({
            data: {
              intakeId,
              batchId,
              coveredServiceClientKeys: item.row
                .coveredServiceClientKeys as Prisma.InputJsonValue,
              serviceClientKey: item.service.clientKey,
              serviceKind: item.service.kind,
              serviceTitleSnapshot:
                item.service.kind === 'HOTEL'
                  ? snapshot.hotelSelection!.hotelNameSnapshot
                  : (item.row.coveredServiceClientKeys?.length ?? 0) > 1
                    ? 'ترانسفر رفت‌وبرگشت'
                    : item.service.titleSnapshot,
              supplierOrganizationId:
                item.broker.source === 'BROKER' ? null : item.broker.id,
              supplierBrokerId:
                item.broker.source === 'BROKER' ? item.broker.id : null,
              supplierNameSnapshot: item.broker.name,
              version: input.expectedVersion + index + 1,
              amount: item.amount,
              currencyCode: item.row.currencyCode,
              passengerPrices: item.passengerPrices!,
              actorUserId: actor.userId,
              idempotencyKey: `${key}:${index}`,
              fingerprint,
            },
          });
          if (moneyUnits(item.amount) > 0n)
            await this.purchaseFx?.capture(tx, {
              reservationPurchaseId: purchase.id,
              branchId: intake.branchId,
              actorUserId: actor.userId,
              currencyCode: item.row.currencyCode,
              amount: item.amount.toString(),
              ...(item.row.purchaseRateToIrr
                ? { rateToIrr: item.row.purchaseRateToIrr }
                : {}),
              baselineAt: purchase.createdAt,
            });
        }
        return { version: 1 as const, data: { batchId } };
      });
    } catch (error) {
      const saved =
        await this.database.client.reservationServicePurchase.findUnique({
          where: unique,
        });
      if (saved && saved.fingerprint === fingerprint)
        return { version: 1 as const, data: { batchId: saved.batchId } };
      throw error;
    }
  }

  async record(
    intakeId: string,
    input: ReservationServicePurchaseInputV1,
    actor: AuthenticatedActor,
    key?: string,
    salesContractId?: string,
  ) {
    if (
      !salesContractId &&
      (!actor.permissions.includes('reservations.read') ||
        !actor.permissions.includes('reservations.hotel_purchase.write'))
    )
      throw new ForbiddenException('مجوز ثبت خرید خدمات وجود ندارد.');
    if (!UUID.test(intakeId) || !key?.trim() || key.length > 160)
      throw new BadRequestException('شناسه درخواست و کلید ثبت معتبر لازم است.');
    const total = input?.serviceClientKey === CONTRACT_TOTAL_PURCHASE_KEY;
    if (total && !salesContractId) throw new ForbiddenException();
    validateServicePurchase(input, true);
    if (
      input.coveredServiceClientKeys ||
      input.transferUnitAmount ||
      input.pricingCalculation ||
      input.roomPrices !== undefined
    )
      throw new BadRequestException(
        'خرید مشترک فقط از مسیر درخواست خرید قرارداد ثبت می‌شود.',
      );
    const intake = await this.database.client.reservationIntake.findUnique({
      where: { id: intakeId },
    });
    if (!intake || !actor.branchIds.includes(intake.branchId))
      throw new NotFoundException('درخواست رزرواسیون در دسترس نیست.');
    const snapshot = intake.snapshot as unknown as SalesReservationRequestV1;
    const service = purchasableReservationService(
      snapshot,
      input.serviceClientKey,
    );
    if (!service)
      throw new BadRequestException(
        'خدمت انتخاب‌شده متعلق به این قرارداد نیست.',
      );
    if (service.kind === 'INSURANCE')
      throw new BadRequestException('هزینه بیمه از API بیمه دریافت می‌شود.');
    if (!['HOTEL', 'TRANSFER'].includes(service.kind))
      validateServicePurchase(input);
    if (service.kind === 'FLIGHT') {
      const ticket = snapshot.ticketSelections?.find(
        (item) => item.serviceClientKey === service.clientKey,
      );
      const offerId = ticket?.offerId ?? service.referenceId;
      const floating = offerId
        ? (await this.tickets?.documentSupply(offerId, actor.branchIds)) ===
          'FLOATING'
        : service.metadata?.contractFlightVersion === 1;
      if (!floating)
        throw new BadRequestException(
          'هزینه ظرفیت شرکت فقط یک‌بار برای کل پرواز ثبت می‌شود.',
        );
    }
    if (total || ['HOTEL', 'TRANSFER', 'FLIGHT'].includes(service.kind))
      await this.assertPurchaseOwner(intake, actor, salesContractId);
    else if (salesContractId) throw new ForbiddenException();
    if (!total && !['HOTEL', 'TRANSFER', 'FLIGHT'].includes(service.kind))
      throw new BadRequestException(
        'قیمت خرید بلیط هنگام تعریف بلیط در مدیریت بلیط ثبت و برای مالی ارسال می‌شود.',
      );
    const [broker] = await Promise.all([
      this.purchaseSupplier(input.supplierOrganizationId, !!salesContractId),
      this.directory.currencyReference(input.currencyCode),
    ]);
    if (input.totalPassengerPrices !== undefined) {
      if (
        !total ||
        !salesContractId ||
        key!.length > 140 ||
        input.passengerPrices ||
        input.legacyGuestPrices
      )
        throw new BadRequestException(
          'خرید مسافری فقط برای خرید کل شناور مجاز است.',
        );
      const groups = floatingPassengerPurchaseGroups(
        snapshot,
        input.totalPassengerPrices,
      );
      for (const group of groups)
        await this.directory.currencyReference(group.currencyCode);
      return recordFloatingPassengerPurchase(
        this.database,
        this.purchaseFx,
        intake,
        actor,
        input,
        key!,
        broker,
        groups,
        snapshot.serviceSelections.map((s) => s.clientKey),
      );
    }
    const hotelPricing =
      service.kind === 'HOTEL'
        ? hotelPassengerPurchase(
            snapshot,
            service.clientKey,
            input.passengerPrices ?? [],
            input.legacyGuestPrices,
          )
        : null;
    if (
      hotelPricing &&
      moneyUnits(input.amount) !== moneyUnits(hotelPricing.amount)
    )
      throw new BadRequestException(
        'جمع قیمت مسافران هتل با مبلغ خرید یکسان نیست.',
      );
    if (
      service.kind !== 'HOTEL' &&
      (input.passengerPrices || input.legacyGuestPrices)
    )
      throw new BadRequestException(
        'قیمت مسافری فقط برای خرید هتل ثبت می‌شود.',
      );
    const hotelSavings =
      hotelPricing && this.savings
        ? await this.savings.quote(
            snapshot,
            intake.branchId,
            input.currencyCode,
            actor,
            hotelPricing.amount,
          )
        : undefined;
    const fingerprint = createHash('sha256')
      .update(JSON.stringify({ intakeId, ...input }))
      .digest('hex');
    const unique = {
      actorUserId_idempotencyKey: {
        actorUserId: actor.userId,
        idempotencyKey: key,
      },
    };
    const replay = (row: {
      fingerprint: string;
      id: string;
      version: number;
    }) => {
      if (row.fingerprint !== fingerprint)
        throw new ConflictException(
          'این کلید ثبت قبلاً برای اطلاعات دیگری استفاده شده است.',
        );
      return {
        version: 1 as const,
        data: { id: row.id, version: row.version },
      };
    };
    const previous =
      await this.database.client.reservationServicePurchase.findUnique({
        where: unique,
      });
    if (previous) return replay(previous);
    try {
      return await this.database.client.$transaction(async (tx) => {
        await this.contractWorkflow?.assertOperation(
          tx,
          intake.contractId,
          'RESERVATION',
          actor,
        );
        if (salesContractId)
          await assertFloatingPurchaseMode(
            tx,
            intake.contractId,
            intake.branchId,
            total,
          );
        const settlement =
          service.kind === 'FLIGHT'
            ? await customerPurchaseSettlement(
                tx,
                intake.contractId,
                actor.branchIds,
              )
            : null;
        if (settlement?.cancelled)
          throw new ConflictException(
            'خرید بلیط برای قرارداد ابطال‌شده مجاز نیست.',
          );
        const refundHolds = settlement
          ? await reservedCustomerRefunds(
              tx,
              settlement.receipts,
              settlement.branchId,
            )
          : new Map<string, string>();
        await tx.$queryRaw(
          Prisma.sql`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended(${intakeId}, 0))`,
        );
        const updated = await tx.reservationIntake.updateMany({
          where: {
            id: intakeId,
            branchId: { in: actor.branchIds },
            purchaseVersion: input.expectedVersion,
          },
          data: { purchaseVersion: { increment: 1 } },
        });
        if (updated.count !== 1)
          throw new ConflictException(
            'خرید خدمات هم‌زمان تغییر کرده است؛ اطلاعات را تازه کنید.',
          );
        const row = await tx.reservationServicePurchase.create({
          data: {
            intakeId,
            serviceClientKey: service.clientKey,
            ...(total
              ? {
                  coveredServiceClientKeys: [
                    CONTRACT_TOTAL_PURCHASE_KEY,
                    ...snapshot.serviceSelections.map((s) => s.clientKey),
                  ] as Prisma.InputJsonValue,
                }
              : {}),
            serviceKind: service.kind,
            serviceTitleSnapshot: service.titleSnapshot,
            supplierOrganizationId:
              broker.source === 'BROKER' ? null : broker.id,
            supplierBrokerId: broker.source === 'BROKER' ? broker.id : null,
            supplierNameSnapshot: broker.name,
            version: input.expectedVersion + 1,
            amount: hotelPricing?.amount ?? input.amount,
            currencyCode: input.currencyCode,
            ...(hotelPricing
              ? {
                  passengerPrices: (hotelPricing.legacyGuestPrices
                    ? { legacyGuests: hotelPricing.legacyGuestPrices }
                    : hotelSavings
                      ? {
                          passengers: hotelPricing.passengerPrices,
                          hotelSavings,
                        }
                      : hotelPricing.passengerPrices) as unknown as Prisma.InputJsonValue,
                }
              : {}),
            actorUserId: actor.userId,
            idempotencyKey: key,
            fingerprint,
          },
        });
        if (moneyUnits(hotelPricing?.amount ?? input.amount) > 0n)
          await this.purchaseFx?.capture(tx, {
            reservationPurchaseId: row.id,
            branchId: intake.branchId,
            actorUserId: actor.userId,
            currencyCode: input.currencyCode,
            amount: row.amount.toString(),
            ...(input.purchaseRateToIrr
              ? { rateToIrr: input.purchaseRateToIrr }
              : {}),
            baselineAt: row.createdAt,
          });
        if (settlement)
          await tx.auditEvent.create({
            data: {
              actorUserId: actor.userId,
              action: 'reservations.ticket_purchase.authorized',
              entityType: 'ReservationServicePurchase',
              entityId: row.id,
              outcome: 'SUCCESS',
              metadata: {
                policy: 'COST_RECORD_BEFORE_SETTLEMENT_V1',
                contractId: settlement.contractId,
                contractVersion: settlement.version,
                branchId: settlement.branchId,
                balances: settlement.balances,
                confirmedReceiptIds: settlement.receipts.map(
                  (receipt) => receipt.id,
                ),
                reservedRefunds: [...refundHolds].map(
                  ([currencyCode, amount]) => ({ currencyCode, amount }),
                ),
              },
            },
          });
        return {
          version: 1 as const,
          data: { id: row.id, version: row.version },
        };
      });
    } catch (error) {
      const saved =
        await this.database.client.reservationServicePurchase.findUnique({
          where: unique,
        });
      if (saved) return replay(saved);
      throw error;
    }
  }
}
