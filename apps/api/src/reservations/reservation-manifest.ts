import { buildPnlManifest } from './pnl-manifest';
import { IamService } from '../iam/iam.service';
import {
  buildTemplateManifest,
  templateManifestWarnings,
} from '../common/manifest/workbook-template';
import { addManifestWarnings, manifestWarningCount } from './manifest-warnings';
import { PassengerCorrectionService } from '../sales/corrections/passenger-correction.service';
import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  Header,
  Headers,
  Inject,
  Injectable,
  Optional,
  Param,
  Post,
  Query,
  Req,
  Res,
  StreamableFile,
  UseGuards,
} from '@nestjs/common';
import { manifestJourneys, type ManifestJourney } from './manifest-journeys';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type {
  AuthenticatedActor,
  CustomerDetail,
  ReservationIntakeV1,
  ReservationManifestTicketCardV1,
  ReservationManifestRouteV1,
  ReservationManifestTicketExportInputV1,
} from '@nora/contracts';
import type { Response } from 'express';
import { DatabaseService } from '../database/database.service';
import { AuthGuard } from '../iam/auth.guard';
import type { AuthenticatedRequest } from '../iam/iam.types';
import { CustomerService } from '../customers/customer.service';
import { DocumentsService } from '../documents/documents.service';
import { FinanceDeliveryService } from '../finance/document-delivery/finance-delivery.module';
import { MasterDataService } from '../master-data/master-data.service';
import { MasterTravelDirectory } from '../master-data/master-travel-directory';
import { TravelWorkflowService } from './travel-workflow.service';
import { TicketPublicService } from '../ticket-catalog/ticket-public.service';
import {
  buildDefaultManifest,
  defaultManifestAge,
  type DefaultManifestRow,
} from './default-manifest';

export const MANIFEST_XLSX_MIME =
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

export const MANIFEST_XLSM_MIME =
  'application/vnd.ms-excel.sheet.macroEnabled.12';

export interface IranAirtourManifestRow {
  firstName: string;
  lastName: string;
  gender: 'MR' | 'MS' | '';
  passengerType: 'ADULT' | 'CHILD' | 'INFANT' | '';
  birthDate: string;
  nationalId: string;
  nationality: string;
  passportNumber: string;
  passportIssuingCountry: string;
  birthCountry: string;
  passportExpiryDate: string;
  cabinClass: string;
  flightNumber?: string;
  flightDate?: string;
  airline?: string;
  contractNumber?: string;
  roomType?: string;
  roomCategory?: string;
  roomNumber?: string;
  hotelName?: string;
  checkIn?: string;
  checkOut?: string;
}

export interface ReservationManifestBatchInput {
  fromDate: string;
  toDate: string;
  includePreviouslyExported?: boolean;
}

const isoDay = /^\d{4}-\d{2}-\d{2}$/;

function validIsoDay(value: unknown): value is string {
  if (typeof value !== 'string' || !isoDay.test(value)) return false;
  const instant = new Date(`${value}T00:00:00.000Z`);
  return (
    !Number.isNaN(instant.valueOf()) && instant.toISOString().startsWith(value)
  );
}

function tehranDay(value: string) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Tehran',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date(value));
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((item) => item.type === type)?.value ?? '';
  return `${part('year')}-${part('month')}-${part('day')}`;
}

export function buildIranAirtourManifest(
  template: Uint8Array,
  passengers: readonly IranAirtourManifestRow[],
) {
  if (!passengers.length)
    throw new BadRequestException('مسافری برای ساخت MANIFEST وجود ندارد.');
  if (passengers.length > 61)
    throw new BadRequestException('این قالب حداکثر ۶۱ مسافر را می‌پذیرد.');
  const warnings = templateManifestWarnings(template, passengers);
  return addManifestWarnings(
    buildTemplateManifest(template, passengers),
    warnings.labels,
    warnings.rows,
    warnings.firstDataRow,
  );
}

const required = (
  passenger: CustomerDetail,
  field: keyof CustomerDetail,
  _label: string,
) => {
  void _label;
  const value = passenger[field];
  return typeof value === 'string' ? value.trim().toUpperCase() : '';
};

@Injectable()
export class ReservationManifestService {
  constructor(
    @Inject(TravelWorkflowService)
    private readonly workflow: TravelWorkflowService,
    @Inject(CustomerService) private readonly customers: CustomerService,
    @Inject(MasterTravelDirectory)
    private readonly directory: MasterTravelDirectory,
    @Inject(FinanceDeliveryService)
    _delivery: FinanceDeliveryService,
    @Inject(DatabaseService) private readonly database: DatabaseService,
    @Optional()
    @Inject(DocumentsService)
    private readonly documents?: DocumentsService,
    @Inject(TicketPublicService) private readonly tickets?: TicketPublicService,
    @Optional()
    @Inject(MasterDataService)
    private readonly master?: MasterDataService,
    @Optional()
    @Inject(PassengerCorrectionService)
    private readonly corrections?: PassengerCorrectionService,
    @Optional()
    @Inject(IamService)
    private readonly iam?: IamService,
  ) {}

  private geographyResolver() {
    const cities = new Map<
      string,
      Promise<{
        name: string;
        englishName: string;
        countryId: string;
        countryName: string;
      }>
    >();
    const countries = new Map<string, Promise<string>>();
    return (id: string, fallback = '') => {
      if (!id)
        return Promise.resolve({
          name: fallback,
          englishName: '',
          countryId: '',
          countryName: '',
        });
      if (!cities.has(id))
        cities.set(
          id,
          this.directory.cityReference(id).then(async (city) => {
            const countryId = city.countryId || '';
            if (countryId && this.master && !countries.has(countryId))
              countries.set(
                countryId,
                this.master
                  .detail('countries', countryId)
                  .then(({ data }) => data.name),
              );
            return {
              ...city,
              countryId,
              countryName: (await countries.get(countryId)) || '',
            };
          }),
        );
      return cities.get(id)!;
    };
  }

  private async selectedTemplate(
    offerId: string,
    actor: AuthenticatedActor,
    day: string,
  ) {
    const id = this.tickets
      ? await this.tickets.manifestSelection(offerId, actor.branchIds)
      : null;
    return id ? this.directory.manifestTemplateById(id, day) : null;
  }

  private ticketPassengerIds(
    snapshot: ReservationIntakeV1['snapshot'],
    offerId: string,
  ) {
    const flightKeys = new Set(
      manifestJourneys(snapshot)
        .filter((ticket) => ticket.offerId === offerId)
        .map((ticket) => ticket.serviceClientKey),
    );
    const assignments = snapshot.passengerAssignments ?? [];
    if (!assignments.length) return [...snapshot.passengerIds];
    return snapshot.passengerIds.filter((id) =>
      assignments.some(
        (a) =>
          a.customerId === id &&
          a.serviceClientKeys.some((key) => flightKeys.has(key)),
      ),
    );
  }

  private validateRange(input: { fromDate: string; toDate: string }) {
    if (!validIsoDay(input.fromDate) || !validIsoDay(input.toDate))
      throw new BadRequestException('بازه تاریخ معتبر نیست.');
    if (input.fromDate > input.toDate)
      throw new BadRequestException('تاریخ شروع باید قبل از تاریخ پایان باشد.');
  }

  private async latestIntakes(actor: AuthenticatedActor) {
    const all = await this.database.client.reservationIntake.findMany({
      where: { branchId: { in: actor.branchIds } },
      orderBy: [{ contractVersion: 'desc' }, { receivedAt: 'desc' }],
    });
    const latest = new Map<string, (typeof all)[number]>();
    for (const intake of all)
      if (!latest.has(intake.contractId)) latest.set(intake.contractId, intake);
    return [...latest.values()];
  }

  private async ticketGroups(
    input: { fromDate: string; toDate: string },
    actor: AuthenticatedActor,
  ) {
    this.validateRange(input);
    const groups = new Map<
      string,
      {
        ticket: ManifestJourney;
        rows: Awaited<ReturnType<ReservationManifestService['latestIntakes']>>;
      }
    >();
    for (const row of await this.latestIntakes(actor)) {
      const snapshot =
        row.snapshot as unknown as ReservationIntakeV1['snapshot'];
      for (const ticket of manifestJourneys(snapshot)) {
        const day = tehranDay(ticket.departureAt);
        if (day < input.fromDate || day > input.toDate) continue;
        const group = groups.get(ticket.offerId) ?? { ticket, rows: [] };
        if (!group.rows.some((item) => item.id === row.id))
          group.rows.push(row);
        groups.set(ticket.offerId, group);
      }
    }
    return [...groups.values()].sort((left, right) =>
      left.ticket.departureAt.localeCompare(right.ticket.departureAt),
    );
  }

  async listRoutes(
    actor: AuthenticatedActor,
  ): Promise<ReservationManifestRouteV1[]> {
    if (!actor.permissions.includes('reservations.read'))
      throw new ForbiddenException('مجوز مشاهده مسیرهای منیفست وجود ندارد.');
    const routes = new Map<string, ReservationManifestRouteV1>();
    const geography = this.geographyResolver();
    for (const row of await this.latestIntakes(actor)) {
      for (const journey of manifestJourneys(
        row.snapshot as unknown as ReservationIntakeV1['snapshot'],
      )) {
        const [origin, destination] = await Promise.all([
          geography(journey.originId, journey.originName),
          geography(journey.destinationId, journey.destinationName),
        ]);
        const route = {
          originId: journey.originId,
          originCityName: origin.name,
          destinationCityName: destination.name,
          destinationId: journey.destinationId,
          originName: journey.originName || origin.englishName || origin.name,
          destinationName:
            journey.destinationName ||
            destination.englishName ||
            destination.name,
          originCountryId: origin.countryId,
          originCountryName: origin.countryName,
          destinationCountryId: destination.countryId,
          destinationCountryName: destination.countryName,
        };
        routes.set(JSON.stringify(route), route);
      }
    }
    return [...routes.values()].sort(
      (a, b) =>
        a.originName.localeCompare(b.originName, 'fa') ||
        a.destinationName.localeCompare(b.destinationName, 'fa'),
    );
  }

  async listTickets(
    input: {
      fromDate: string;
      toDate: string;
      flightSupplyType?: string | undefined;
    },
    actor: AuthenticatedActor,
  ): Promise<ReservationManifestTicketCardV1[]> {
    if (!actor.permissions.includes('reservations.read'))
      throw new ForbiddenException('مجوز مشاهده بلیط‌های MANIFEST وجود ندارد.');
    const supply = input.flightSupplyType ?? 'CHARTER';
    if (!['CHARTER', 'FLOATING'].includes(supply))
      throw new BadRequestException('نوع بلیط منیفست معتبر نیست.');
    const cards: ReservationManifestTicketCardV1[] = [];
    const geography = this.geographyResolver();
    const groups = (await this.ticketGroups(input, actor)).filter((group) =>
      group.ticket.transportType === 'FLIGHT'
        ? (group.ticket.flightSupplyType ?? 'CHARTER') === supply
        : supply === 'CHARTER',
    );
    const inventory = this.tickets
      ? await this.tickets.manifestInventory(
          groups
            .filter(
              (group) =>
                group.ticket.transportType === 'FLIGHT' &&
                group.ticket.flightSupplyType !== 'FLOATING',
            )
            .map((group) => group.ticket.offerId),
          actor.branchIds,
        )
      : [];
    const loads = new Map(inventory.map((load) => [load.offerId, load]));
    for (const group of groups) {
      const ticket = group.ticket;
      const [origin, destination, selection] = await Promise.all([
        geography(ticket.originId, ticket.originName),
        geography(ticket.destinationId, ticket.destinationName),
        (ticket.transportType === 'FLIGHT' &&
        ticket.flightSupplyType !== 'FLOATING'
          ? this.selectedTemplate(
              ticket.offerId,
              actor,
              tehranDay(ticket.departureAt),
            )
          : Promise.resolve(null)
        )
          .then((template) => ({ template, reason: null }))
          .catch((error: unknown) => ({
            template: null,
            reason:
              error instanceof Error
                ? error.message
                : 'قالب منیفست انتخاب‌شده در دسترس نیست.',
          })),
      ]);
      const unavailableReason = selection.reason;
      const template = selection.template;
      cards.push({
        ...loads.get(ticket.offerId),
        offerId: ticket.offerId,
        transportType: ticket.transportType,
        ...(ticket.transportType === 'FLIGHT'
          ? { flightSupplyType: ticket.flightSupplyType ?? 'CHARTER' }
          : {}),
        departureTimeKnown: ticket.departureTimeKnown ?? true,
        direction: ticket.direction,
        originId: ticket.originId,
        originCityName: origin.name,
        destinationCityName: destination.name,
        destinationId: ticket.destinationId,
        originCountryId: origin.countryId,
        originCountryName: origin.countryName,
        destinationCountryId: destination.countryId,
        destinationCountryName: destination.countryName,
        carrierName: ticket.carrierNameSnapshot,
        serviceNumber: ticket.serviceNumberSnapshot,
        originName: ticket.originName || origin.englishName || origin.name,
        destinationName:
          ticket.destinationName || destination.englishName || destination.name,
        departureAt: ticket.departureAt,
        arrivalAt: ticket.arrivalAt,
        contractCount: group.rows.length,
        passengerCount: group.rows.reduce((sum, row) => {
          const snapshot =
            row.snapshot as unknown as ReservationIntakeV1['snapshot'];
          return sum + this.ticketPassengerIds(snapshot, ticket.offerId).length;
        }, 0),
        template: unavailableReason
          ? null
          : template
            ? {
                id: template.id,
                name: template.name,
                versionNumber: template.versionNumber,
              }
            : { id: 'default', name: 'گزارش‌گیری', versionNumber: 1 },
        unavailableReason,
      });
    }
    return cards;
  }

  private requirePermissions(actor: AuthenticatedActor) {
    for (const permission of [
      'reservations.read',
      'reservations.documents.manage',
      'customers.read',
      'customers.sensitive.read',
    ])
      if (!actor.permissions.includes(permission as never))
        throw new ForbiddenException('مجوز تهیه MANIFEST مسافران وجود ندارد.');
  }

  private async passengerRows(
    intake: Awaited<ReturnType<TravelWorkflowService['detail']>>,
    actor: AuthenticatedActor,
    traceId?: string,
    offerId?: string,
  ) {
    const flight = manifestJourneys(intake.snapshot).find((ticket) =>
      offerId
        ? ticket.offerId === offerId
        : ticket.transportType === 'FLIGHT' && ticket.direction === 'OUTBOUND',
    );
    if (!flight)
      throw new BadRequestException('پرواز رفت قرارداد ثبت نشده است.');
    const cabin = !flight.cabinClassCode
      ? ''
      : /BUSINESS|^B$/i.test(flight.cabinClassCode)
        ? 'B'
        : /FIRST|^F$/i.test(flight.cabinClassCode)
          ? 'F'
          : 'Y';
    const assignments = new Map(
      (intake.snapshot.passengerAssignments ?? []).map((item) => [
        item.customerId,
        item,
      ]),
    );
    const order = offerId
      ? [
          ...new Set([
            ...intake.workflow.roomOrder,
            ...intake.snapshot.passengerIds,
          ]),
        ]
      : intake.workflow.roomOrder.length
        ? intake.workflow.roomOrder
        : intake.snapshot.passengerIds;
    const passengers: IranAirtourManifestRow[] = [];
    const corrections = await this.corrections?.effective(
      intake.snapshot.contractId,
      actor,
    );
    const selectedIds = new Set(
      offerId
        ? this.ticketPassengerIds(intake.snapshot, offerId)
        : intake.snapshot.passengerIds,
    );
    for (const customerId of order.filter((id) => selectedIds.has(id))) {
      const customer = (
        await this.customers.detail(
          customerId,
          actor,
          traceId,
          'customer-verification',
        )
      ).data;
      const corrected = corrections?.get(customerId);
      if (corrected)
        Object.assign(customer, {
          birthDate: corrected.birthDate,
          passportNumber: corrected.passportNumber,
          passportExpiryDate: corrected.passportExpiryDate,
        });
      const override = intake.workflow.ageOverrides[customerId];
      const personRoom = intake.workflow.supplierFormSettings?.passengers.find(
        (p) => p.id === customerId,
      );
      const roomId = personRoom?.roomOrdinal;
      const rooms = intake.snapshot.hotelSelection?.rooms ?? [];
      const room = roomId
        ? rooms.find((r) => r.ordinal === roomId)
        : rooms.length === 1
          ? rooms[0]
          : undefined;
      passengers.push({
        flightNumber: flight.serviceNumberSnapshot,
        flightDate: tehranDay(flight.departureAt),
        airline: flight.carrierNameSnapshot,
        contractNumber: intake.snapshot.contractNumber,
        roomType: room?.roomTypeNameSnapshot ?? personRoom?.roomType ?? '',
        roomCategory: room?.roomCategory
          ? {
              SINGLE: 'SGL',
              DOUBLE: 'DBL',
              DOUBLE_EXTRA: 'DBL+EX',
              TRIPLE: 'TPL',
              FAMILY: 'FAMILY',
            }[room.roomCategory]
          : '',
        roomNumber: room ? String(room.ordinal) : '',
        hotelName: intake.snapshot.hotelSelection?.hotelNameSnapshot ?? '',
        checkIn: intake.snapshot.hotelSelection?.checkInDate ?? '',
        checkOut: intake.snapshot.hotelSelection?.checkOutDate ?? '',

        firstName: required(customer, 'passportFirstName', 'نام لاتین پاسپورت'),
        lastName: required(
          customer,
          'passportLastName',
          'نام خانوادگی لاتین پاسپورت',
        ),
        gender:
          customer.gender === 'M' ? 'MR' : customer.gender === 'F' ? 'MS' : '',
        passengerType: defaultManifestAge(
          assignments.get(customerId)?.ageCategory,
          customer.birthDate,
          tehranDay(flight.departureAt),
          override,
        ) as IranAirtourManifestRow['passengerType'],
        birthDate: required(customer, 'birthDate', 'تاریخ تولد'),
        nationalId: customer.nationalId?.trim() ?? '',
        nationality: required(customer, 'nationalityCode', 'ملیت ISO3'),
        passportNumber: required(customer, 'passportNumber', 'شماره پاسپورت'),
        passportIssuingCountry: required(
          customer,
          'passportIssuingCountryCode',
          'کشور صادرکننده پاسپورت ISO3',
        ),
        birthCountry: required(
          customer,
          'birthCountryCode',
          'کشور محل تولد ISO3',
        ),
        passportExpiryDate: required(
          customer,
          'passportExpiryDate',
          'تاریخ انقضای پاسپورت',
        ),
        cabinClass: cabin,
      });
    }
    return passengers;
  }

  private async defaultPassengerRows(
    intake: Awaited<ReturnType<TravelWorkflowService['detail']>>,
    actor: AuthenticatedActor,
    offerId: string,
    international: boolean,
    destinationName: string,
    traceId?: string,
  ): Promise<DefaultManifestRow[]> {
    const flight = manifestJourneys(intake.snapshot).find(
      (ticket) => ticket.offerId === offerId,
    );
    if (!flight) throw new BadRequestException('بلیط در قرارداد ثبت نشده است.');
    const allowed = new Set(this.ticketPassengerIds(intake.snapshot, offerId));
    const order = [
      ...new Set([
        ...intake.workflow.roomOrder,
        ...intake.snapshot.passengerIds,
      ]),
    ].filter((id) => allowed.has(id));
    const sellerName =
      intake.salesOwnerUserId && this.iam
        ? ((
            await this.iam.reservationResponsibilityNames(
              [intake.salesOwnerUserId],
              intake.branchId,
              actor,
            )
          ).get(intake.salesOwnerUserId) ?? '')
        : '';
    const rows: DefaultManifestRow[] = [];
    const corrections = await this.corrections?.effective(
      intake.snapshot.contractId,
      actor,
    );
    for (const customerId of order) {
      const customer = (
        await this.customers.detail(
          customerId,
          actor,
          traceId,
          'customer-verification',
        )
      ).data;
      const corrected = corrections?.get(customerId);
      if (corrected)
        Object.assign(customer, {
          birthDate: corrected.birthDate,
          passportNumber: corrected.passportNumber,
          passportExpiryDate: corrected.passportExpiryDate,
        });
      const assignment = intake.snapshot.passengerAssignments?.find(
        (item) => item.customerId === customerId,
      );
      rows.push({
        contractName: intake.snapshot.contractNumber,
        sellerName,
        destination: destinationName,
        firstName: international
          ? required(customer, 'passportFirstName', 'نام لاتین پاسپورت')
          : customer.firstName?.trim() ||
            customer.passportFirstName?.trim() ||
            '',
        lastName: international
          ? required(customer, 'passportLastName', 'نام خانوادگی لاتین پاسپورت')
          : customer.lastName?.trim() ||
            customer.passportLastName?.trim() ||
            '',
        flightDate: tehranDay(flight.departureAt),
        ticket: flight.serviceNumberSnapshot,
        airline: flight.carrierNameSnapshot,
        ageCategory: defaultManifestAge(
          assignment?.ageCategory,
          customer.birthDate,
          tehranDay(flight.departureAt),
          intake.workflow.ageOverrides[customerId],
        ),
        nationality: customer.nationalityCode?.trim() ?? '',
        birthDate: customer.birthDate ?? '',
        gender:
          customer.gender === 'M' ? 'mr' : customer.gender === 'F' ? 'mrs' : '',
        cabinClass: flight.cabinClassCode,
        nationalId: customer.nationalId?.trim() ?? '',
        passportNumber: international
          ? required(customer, 'passportNumber', 'شماره پاسپورت')
          : '',
        passportExpiryDate: international
          ? required(customer, 'passportExpiryDate', 'تاریخ انقضای پاسپورت')
          : '',
      });
    }
    return rows;
  }

  async templateChoices(
    search: string,
    page: number,
    actor: AuthenticatedActor,
  ) {
    this.requirePermissions(actor);
    if (
      typeof search !== 'string' ||
      search.length > 160 ||
      !Number.isSafeInteger(page) ||
      page < 1 ||
      page > 10000
    )
      throw new BadRequestException('فیلتر قالب منیفست معتبر نیست.');
    return this.directory.manifestTemplateChoices(search, page);
  }

  async exportTicket(
    offerId: string,
    input: ReservationManifestTicketExportInputV1,
    idempotencyKey: string | undefined,
    actor: AuthenticatedActor,
    traceId?: string,
  ) {
    this.requirePermissions(actor);
    this.validateRange(input);
    if (!idempotencyKey?.trim())
      throw new BadRequestException('شناسه یکتای درخواست الزامی است.');
    const group = (await this.ticketGroups(input, actor)).find(
      (candidate) => candidate.ticket.offerId === offerId,
    );
    if (!group)
      throw new BadRequestException('بلیط انتخاب‌شده در این بازه وجود ندارد.');
    const ticket = group.ticket;
    if (
      input.manifestTemplateId !== undefined &&
      (typeof input.manifestTemplateId !== 'string' ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
          input.manifestTemplateId,
        ))
    )
      throw new BadRequestException(
        'قالب منیفست انتخاب‌شده فعال یا معتبر نیست.',
      );
    if (
      input.builtinTemplate !== undefined &&
      (!['DEFAULT_MANIFEST', 'REPORT'].includes(input.builtinTemplate) ||
        input.manifestTemplateId !== undefined)
    )
      throw new BadRequestException(
        'قالب منیفست انتخاب‌شده فعال یا معتبر نیست.',
      );
    const template = input.builtinTemplate
      ? null
      : input.manifestTemplateId
        ? await this.directory.manifestTemplateById(
            input.manifestTemplateId,
            tehranDay(ticket.departureAt),
          )
        : ticket.transportType === 'FLIGHT' &&
            ticket.flightSupplyType !== 'FLOATING'
          ? await this.selectedTemplate(
              offerId,
              actor,
              tehranDay(ticket.departureAt),
            )
          : null;
    if (template && !this.documents)
      throw new BadRequestException('سرویس فایل قالب MANIFEST آماده نیست.');

    const persistedKey =
      'ticket:' +
      offerId +
      ':' +
      idempotencyKey.trim() +
      (input.manifestTemplateId ? ':' + input.manifestTemplateId : '') +
      (input.builtinTemplate ? ':builtin:' + input.builtinTemplate : '');
    const existing =
      await this.database.client.reservationManifestExport.findUnique({
        where: {
          actorUserId_idempotencyKey: {
            actorUserId: actor.userId,
            idempotencyKey: persistedKey,
          },
        },
        include: { items: true },
      });
    if (
      existing &&
      (existing.fromDate.toISOString().slice(0, 10) !== input.fromDate ||
        existing.toDate.toISOString().slice(0, 10) !== input.toDate ||
        existing.includePreviouslyExported !==
          Boolean(input.includePreviouslyExported))
    )
      throw new BadRequestException(
        'این شناسه درخواست قبلاً برای تنظیمات دیگری استفاده شده است.',
      );

    let candidates = group.rows;
    if (existing) {
      const selectedIds = new Set(existing.items.map((item) => item.intakeId));
      candidates = candidates.filter((row) => selectedIds.has(row.id));
    } else if (!input.includePreviouslyExported && candidates.length) {
      const previous =
        await this.database.client.reservationManifestExportItem.findMany({
          where: {
            intakeId: { in: candidates.map((row) => row.id) },
            outboundDepartureAt: new Date(ticket.departureAt),
            export:
              ticket.transportType === 'FLIGHT' &&
              ticket.direction === 'OUTBOUND'
                ? {
                    OR: [
                      {
                        idempotencyKey: {
                          startsWith: 'ticket:' + offerId + ':',
                        },
                      },
                      { idempotencyKey: { not: { startsWith: 'ticket:' } } },
                    ],
                  }
                : { idempotencyKey: { startsWith: 'ticket:' + offerId + ':' } },
          },
          select: { intakeId: true },
          distinct: ['intakeId'],
        });
      const seen = new Set(previous.map((item) => item.intakeId));
      candidates = candidates.filter((row) => !seen.has(row.id));
    }

    const selected = candidates;
    const skippedFinanceCount = 0;
    if (!selected.length)
      throw new BadRequestException(
        input.includePreviouslyExported
          ? 'برای این بلیط قرارداد قابل خروجی وجود ندارد.'
          : 'برای این بلیط قرارداد جدید قابل خروجی وجود ندارد.',
      );

    let bytes: Uint8Array;
    let passengerCount: number;
    if (template) {
      const rows: IranAirtourManifestRow[] = [];
      const file = await this.documents!.readManifestTemplateReference(
        template.fileReferenceId,
        actor,
      );
      const chunks: Buffer[] = [];
      for await (const chunk of file.stream)
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      const templateBytes = Buffer.concat(chunks);
      for (const row of selected) {
        const intake = await this.workflow.detail(row.id, actor.branchIds);
        rows.push(
          ...(await this.passengerRows(intake, actor, traceId, offerId)),
        );
      }
      bytes = buildIranAirtourManifest(templateBytes, rows);
      passengerCount = rows.length;
    } else if (input.builtinTemplate === 'DEFAULT_MANIFEST') {
      const countries = await Promise.all(
        [ticket.originId, ticket.destinationId].map((id) =>
          id
            ? this.directory.cityReference(id)
            : Promise.resolve({ countryId: null }),
        ),
      );
      if (
        ticket.transportType === 'FLIGHT' &&
        countries.some((city) => !city.countryId)
      )
        throw new BadRequestException(
          'کشور مبدأ و مقصد برای تهیه منیفست مشخص نیست.',
        );
      const domestic = Boolean(
        countries[0]?.countryId &&
        countries[0].countryId === countries[1]?.countryId,
      );
      const rows: IranAirtourManifestRow[] = [];
      for (const row of selected) {
        const intake = await this.workflow.detail(row.id, actor.branchIds);
        rows.push(
          ...(await this.passengerRows(intake, actor, traceId, offerId)),
        );
      }
      bytes = buildPnlManifest(
        await readFile(
          join(__dirname, 'templates', 'default-pnl-manifest.xlsm'),
        ),
        rows,
        { domestic },
      );
      passengerCount = rows.length;
    } else {
      const [origin, destination] = await Promise.all([
        ticket.originId
          ? this.directory.cityReference(ticket.originId)
          : Promise.resolve({
              name: ticket.originName ?? '',
              englishName: '',
              countryId: null,
            }),
        ticket.destinationId
          ? this.directory.cityReference(ticket.destinationId)
          : Promise.resolve({
              name: ticket.destinationName ?? '',
              englishName: '',
              countryId: null,
            }),
      ]);
      if (
        ticket.transportType === 'FLIGHT' &&
        (!origin.countryId || !destination.countryId)
      )
        throw new BadRequestException(
          'کشور مبدأ و مقصد برای تهیه منیفست مشخص نیست.',
        );
      const international = Boolean(
        origin.countryId &&
        destination.countryId &&
        origin.countryId !== destination.countryId,
      );
      const rows: DefaultManifestRow[] = [];
      for (const row of selected) {
        const intake = await this.workflow.detail(row.id, actor.branchIds);
        rows.push(
          ...(await this.defaultPassengerRows(
            intake,
            actor,
            offerId,
            international,
            ticket.destinationName ||
              destination.englishName ||
              destination.name,
            traceId,
          )),
        );
      }
      bytes = buildDefaultManifest(rows, international, ticket.transportType);
      passengerCount = rows.length;
    }

    if (!existing) {
      await this.database.client.reservationManifestExport.create({
        data: {
          actorUserId: actor.userId,
          idempotencyKey: persistedKey,
          fromDate: new Date(input.fromDate + 'T00:00:00.000Z'),
          toDate: new Date(input.toDate + 'T00:00:00.000Z'),
          includePreviouslyExported: Boolean(input.includePreviouslyExported),
          contractCount: selected.length,
          passengerCount,
          skippedFinanceCount,
          items: {
            create: selected.map((row) => ({
              intakeId: row.id,
              contractId: row.contractId,
              contractVersion: row.contractVersion,
              outboundDepartureAt: new Date(ticket.departureAt),
            })),
          },
        },
      });
    }
    return {
      bytes,
      contractCount: selected.length,
      passengerCount,
      skippedFinanceCount,
      fileExtension:
        input.builtinTemplate === 'DEFAULT_MANIFEST'
          ? ('xlsm' as const)
          : ('xlsx' as const),
      fileName: (
        ticket.carrierNameSnapshot +
        '-' +
        ticket.serviceNumberSnapshot +
        '-' +
        tehranDay(ticket.departureAt)
      )
        .replace(/[^A-Za-z0-9_-]/g, '_')
        .replace(/_+/g, '_'),
    };
  }

  private async isIranAirtourAntalya(
    snapshot: ReservationIntakeV1['snapshot'],
  ) {
    const flight = snapshot.ticketSelections?.find(
      (ticket) => ticket.direction === 'OUTBOUND',
    );
    if (
      !flight ||
      !/(IRAN\s*AIRTOUR|ایران\s*ایرتور)/i.test(flight.carrierNameSnapshot)
    )
      return false;
    const destination = await this.directory.cityReference(
      snapshot.hotelSelection?.cityId ?? flight.destinationId,
    );
    return /(ANTALYA|آنتالیا)/i.test(
      `${destination.name} ${destination.englishName}`,
    );
  }

  async exportRange(
    input: ReservationManifestBatchInput,
    idempotencyKey: string | undefined,
    actor: AuthenticatedActor,
    traceId?: string,
  ) {
    this.requirePermissions(actor);
    if (!idempotencyKey?.trim())
      throw new BadRequestException('شناسه یکتای درخواست الزامی است.');
    if (!validIsoDay(input.fromDate) || !validIsoDay(input.toDate))
      throw new BadRequestException('بازه تاریخ معتبر نیست.');
    if (input.fromDate > input.toDate)
      throw new BadRequestException('تاریخ شروع باید قبل از تاریخ پایان باشد.');

    const existing =
      await this.database.client.reservationManifestExport.findUnique({
        where: {
          actorUserId_idempotencyKey: {
            actorUserId: actor.userId,
            idempotencyKey: idempotencyKey.trim(),
          },
        },
        include: {
          items: {
            orderBy: [{ outboundDepartureAt: 'asc' }, { contractId: 'asc' }],
          },
        },
      });
    if (
      existing &&
      (existing.fromDate.toISOString().slice(0, 10) !== input.fromDate ||
        existing.toDate.toISOString().slice(0, 10) !== input.toDate ||
        existing.includePreviouslyExported !==
          Boolean(input.includePreviouslyExported))
    )
      throw new BadRequestException(
        'این شناسه درخواست قبلاً برای تنظیمات دیگری استفاده شده است.',
      );

    let selectedIds = existing?.items.map((item) => item.intakeId);
    const skippedFinanceCount = 0;
    let selectedMetadata:
      | {
          id: string;
          contractId: string;
          contractVersion: number;
          outboundDepartureAt: Date;
        }[]
      | undefined;

    if (!selectedIds) {
      const all = await this.database.client.reservationIntake.findMany({
        where: { branchId: { in: actor.branchIds } },
        orderBy: [{ contractVersion: 'desc' }, { receivedAt: 'desc' }],
      });
      const latest = new Map<string, (typeof all)[number]>();
      for (const intake of all)
        if (!latest.has(intake.contractId))
          latest.set(intake.contractId, intake);

      const dated: {
        row: (typeof all)[number];
        outboundDepartureAt: Date;
      }[] = [];
      for (const row of latest.values()) {
        const snapshot =
          row.snapshot as unknown as ReservationIntakeV1['snapshot'];
        const outbound = snapshot.ticketSelections?.find(
          (ticket) => ticket.direction === 'OUTBOUND',
        );
        if (!outbound) continue;
        const day = tehranDay(outbound.departureAt);
        if (day < input.fromDate || day > input.toDate) continue;
        if (!(await this.isIranAirtourAntalya(snapshot))) continue;
        dated.push({
          row,
          outboundDepartureAt: new Date(outbound.departureAt),
        });
      }
      dated.sort(
        (left, right) =>
          left.outboundDepartureAt.valueOf() -
            right.outboundDepartureAt.valueOf() ||
          (
            left.row.snapshot as unknown as ReservationIntakeV1['snapshot']
          ).contractNumber.localeCompare(
            (right.row.snapshot as unknown as ReservationIntakeV1['snapshot'])
              .contractNumber,
          ),
      );

      let filtered = dated;
      if (!input.includePreviouslyExported && dated.length) {
        const previous =
          await this.database.client.reservationManifestExportItem.findMany({
            where: { intakeId: { in: dated.map(({ row }) => row.id) } },
            select: { intakeId: true },
            distinct: ['intakeId'],
          });
        const seen = new Set(previous.map((item) => item.intakeId));
        filtered = dated.filter(({ row }) => !seen.has(row.id));
      }

      selectedMetadata = [];
      for (const candidate of filtered) {
        selectedMetadata.push({
          id: candidate.row.id,
          contractId: candidate.row.contractId,
          contractVersion: candidate.row.contractVersion,
          outboundDepartureAt: candidate.outboundDepartureAt,
        });
      }
      selectedIds = selectedMetadata.map((item) => item.id);
    }

    if (!selectedIds.length)
      throw new BadRequestException(
        input.includePreviouslyExported
          ? 'در این بازه قرارداد قابل خروجی وجود ندارد.'
          : 'در این بازه قرارداد جدید قابل خروجی وجود ندارد.',
      );

    const rows: IranAirtourManifestRow[] = [];
    for (const id of selectedIds) {
      const intake = await this.workflow.detail(id, actor.branchIds);
      rows.push(...(await this.passengerRows(intake, actor, traceId)));
    }
    const template = await readFile(
      join(__dirname, 'templates', 'iran-airtour-antalya-pax-list.xlsx'),
    );
    const bytes = buildIranAirtourManifest(template, rows);

    if (!existing) {
      await this.database.client.reservationManifestExport.create({
        data: {
          actorUserId: actor.userId,
          idempotencyKey: idempotencyKey.trim(),
          fromDate: new Date(`${input.fromDate}T00:00:00.000Z`),
          toDate: new Date(`${input.toDate}T00:00:00.000Z`),
          includePreviouslyExported: Boolean(input.includePreviouslyExported),
          contractCount: selectedIds.length,
          passengerCount: rows.length,
          skippedFinanceCount,
          items: {
            create: selectedMetadata!.map((item) => ({
              intakeId: item.id,
              contractId: item.contractId,
              contractVersion: item.contractVersion,
              outboundDepartureAt: item.outboundDepartureAt,
            })),
          },
        },
      });
    }
    return {
      bytes,
      contractCount: selectedIds.length,
      passengerCount: rows.length,
      skippedFinanceCount,
      fromDate: input.fromDate,
      toDate: input.toDate,
      includePreviouslyExported: Boolean(input.includePreviouslyExported),
    };
  }

  async export(id: string, actor: AuthenticatedActor, traceId?: string) {
    this.requirePermissions(actor);
    const intake = await this.workflow.detail(id, actor.branchIds);
    const destination = await this.directory.cityReference(
      intake.snapshot.hotelSelection?.cityId ??
        intake.snapshot.ticketSelections?.find(
          (ticket) => ticket.direction === 'OUTBOUND',
        )?.destinationId ??
        '',
    );
    if (
      !/(ANTALYA|آنتالیا)/i.test(
        `${destination.name} ${destination.englishName}`,
      )
    )
      throw new BadRequestException(
        'قالب ایران ایرتور فقط برای قراردادهای مقصد آنتالیا فعال است.',
      );
    const flight = intake.snapshot.ticketSelections?.find(
      (ticket) => ticket.direction === 'OUTBOUND',
    );
    if (
      !flight ||
      !/(IRAN\s*AIRTOUR|ایران\s*ایرتور)/i.test(flight.carrierNameSnapshot)
    )
      throw new BadRequestException(
        'پرواز رفت این قرارداد متعلق به ایران ایرتور نیست.',
      );
    const cabin = !flight.cabinClassCode
      ? ''
      : /BUSINESS|^B$/i.test(flight.cabinClassCode)
        ? 'B'
        : /FIRST|^F$/i.test(flight.cabinClassCode)
          ? 'F'
          : 'Y';
    const assignments = new Map(
      (intake.snapshot.passengerAssignments ?? []).map((item) => [
        item.customerId,
        item,
      ]),
    );
    const order = intake.workflow.roomOrder.length
      ? intake.workflow.roomOrder
      : intake.snapshot.passengerIds;
    const passengers: IranAirtourManifestRow[] = [];
    const corrections = await this.corrections?.effective(
      intake.snapshot.contractId,
      actor,
    );
    for (const customerId of order) {
      const customer = (
        await this.customers.detail(
          customerId,
          actor,
          traceId,
          'customer-verification',
        )
      ).data;
      const corrected = corrections?.get(customerId);
      if (corrected)
        Object.assign(customer, {
          birthDate: corrected.birthDate,
          passportNumber: corrected.passportNumber,
          passportExpiryDate: corrected.passportExpiryDate,
        });
      const override = intake.workflow.ageOverrides[customerId];
      const age = override ?? assignments.get(customerId)?.ageCategory;
      passengers.push({
        firstName: required(customer, 'passportFirstName', 'نام لاتین پاسپورت'),
        lastName: required(
          customer,
          'passportLastName',
          'نام خانوادگی لاتین پاسپورت',
        ),
        gender:
          customer.gender === 'M' ? 'MR' : customer.gender === 'F' ? 'MS' : '',
        passengerType:
          age === 'INF' || age === 'INFANT'
            ? 'INFANT'
            : age === 'CHD' || age === 'CHILD'
              ? 'CHILD'
              : age === 'ADT' || age === 'ADULT'
                ? 'ADULT'
                : '',
        birthDate: required(customer, 'birthDate', 'تاریخ تولد'),
        nationalId: customer.nationalId?.trim() ?? '',
        nationality: required(customer, 'nationalityCode', 'ملیت ISO3'),
        passportNumber: required(customer, 'passportNumber', 'شماره پاسپورت'),
        passportIssuingCountry: required(
          customer,
          'passportIssuingCountryCode',
          'کشور صادرکننده پاسپورت ISO3',
        ),
        birthCountry: required(
          customer,
          'birthCountryCode',
          'کشور محل تولد ISO3',
        ),
        passportExpiryDate: required(
          customer,
          'passportExpiryDate',
          'تاریخ انقضای پاسپورت',
        ),
        cabinClass: cabin,
      });
    }
    const template = await readFile(
      join(__dirname, 'templates', 'iran-airtour-antalya-pax-list.xlsx'),
    );
    return {
      bytes: buildIranAirtourManifest(template, passengers),
      contractNumber: intake.snapshot.contractNumber,
    };
  }
}

@Controller('reservations/requests/:intakeId')
@UseGuards(AuthGuard)
export class ReservationManifestController {
  constructor(
    @Inject(ReservationManifestService)
    private readonly service: ReservationManifestService,
  ) {}

  @Get('manifest.xlsx')
  @Header('Cache-Control', 'private, no-store')
  async export(
    @Param('intakeId') id: string,
    @Req() req: AuthenticatedRequest,
  ) {
    const result = await this.service.export(
      id,
      req.actor,
      req.headers['x-request-id'] as string | undefined,
    );
    return new StreamableFile(result.bytes, {
      type: MANIFEST_XLSX_MIME,
      disposition: `attachment; filename="iran-airtour-${result.contractNumber.replace(/[^A-Za-z0-9_-]/g, '_')}.xlsx"`,
    });
  }
}

@Controller('reservations/manifests')
@UseGuards(AuthGuard)
export class ReservationManifestBatchController {
  constructor(
    @Inject(ReservationManifestService)
    private readonly service: ReservationManifestService,
  ) {}

  @Get('templates')
  @Header('Cache-Control', 'private, no-store')
  templates(
    @Query('search') search: string = '',
    @Query('page') page: string = '1',
    @Req() req: AuthenticatedRequest,
  ) {
    return this.service.templateChoices(search, Number(page), req.actor);
  }

  @Get('routes')
  @Header('Cache-Control', 'private, no-store')
  async routes(@Req() req: AuthenticatedRequest) {
    return { data: await this.service.listRoutes(req.actor) };
  }

  @Get('tickets')
  @Header('Cache-Control', 'private, no-store')
  async tickets(
    @Query('fromDate') fromDate: string,
    @Query('toDate') toDate: string,
    @Query('flightSupplyType') flightSupplyType: string | undefined,
    @Req() req: AuthenticatedRequest,
  ) {
    return {
      data: await this.service.listTickets(
        { fromDate, toDate, flightSupplyType },
        req.actor,
      ),
    };
  }

  @Post('tickets/:offerId.xlsx')
  @Header('Cache-Control', 'private, no-store')
  async exportTicket(
    @Param('offerId') offerId: string,
    @Body() input: ReservationManifestTicketExportInputV1,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.service.exportTicket(
      offerId,
      input,
      idempotencyKey,
      req.actor,
      req.headers['x-request-id'] as string | undefined,
    );
    response.setHeader(
      'X-Nora-Manifest-Warnings',
      manifestWarningCount(result.bytes),
    );
    response.setHeader('X-Nora-Manifest-Contracts', result.contractCount);
    response.setHeader('X-Nora-Manifest-Passengers', result.passengerCount);
    response.setHeader(
      'X-Nora-Manifest-Skipped-Finance',
      result.skippedFinanceCount,
    );
    return new StreamableFile(result.bytes, {
      type:
        result.fileExtension === 'xlsm'
          ? MANIFEST_XLSM_MIME
          : MANIFEST_XLSX_MIME,
      disposition: `attachment; filename="${result.fileName}.${result.fileExtension}"`,
    });
  }

  @Post('iran-airtour-antalya.xlsx')
  @Header('Cache-Control', 'private, no-store')
  async exportRange(
    @Body() input: ReservationManifestBatchInput,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.service.exportRange(
      input,
      idempotencyKey,
      req.actor,
      req.headers['x-request-id'] as string | undefined,
    );
    response.setHeader(
      'X-Nora-Manifest-Warnings',
      manifestWarningCount(result.bytes),
    );
    response.setHeader('X-Nora-Manifest-Contracts', result.contractCount);
    response.setHeader('X-Nora-Manifest-Passengers', result.passengerCount);
    response.setHeader(
      'X-Nora-Manifest-Skipped-Finance',
      result.skippedFinanceCount,
    );
    const mode = result.includePreviouslyExported ? 'all' : 'new';
    return new StreamableFile(result.bytes, {
      type: MANIFEST_XLSX_MIME,
      disposition: `attachment; filename="iran-airtour-antalya-${result.fromDate}-${result.toDate}-${mode}.xlsx"`,
    });
  }
}
