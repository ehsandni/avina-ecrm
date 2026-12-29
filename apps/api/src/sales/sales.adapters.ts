import type { Prisma } from '@nora/database';
import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type {
  AuthenticatedActor,
  SalesTicketSelectionInput,
} from '@nora/contracts';

import { CustomerService } from '../customers/customer.service';
import { TicketPublicService } from '../ticket-catalog/ticket-public.service';

export const SALES_TICKET_AVAILABILITY_PORT = Symbol(
  'SALES_TICKET_AVAILABILITY_PORT',
);

export interface SalesTicketAvailabilityPort {
  reserveForTour?(
    tourDepartureId: string,
    ...args: Parameters<SalesTicketAvailabilityPort['reserve']>
  ): ReturnType<SalesTicketAvailabilityPort['reserve']>;
  currentSelections?(
    selections: readonly SalesTicketSelectionInput[],
    branchId: string,
  ): Promise<SalesTicketSelectionInput[]>;
  amend?(
    tx: Prisma.TransactionClient,
    selections: readonly SalesTicketSelectionInput[],
    branchId: string,
    contractId: string,
    seatCount: number,
    counts?: Readonly<Record<string, number>>,
  ): Promise<void>;
  revalidate(
    offerIds: readonly string[],
    branchId: string,
    selections?: readonly SalesTicketSelectionInput[],
  ): Promise<{ available: boolean; unavailableOfferIds: readonly string[] }>;
  reserve(
    selections: readonly SalesTicketSelectionInput[],
    branchId: string,
    contractId: string,
    seatCount: number,
    expectedTicketTotals?: Readonly<
      Record<
        string,
        {
          amount: string;
          currencyCode: string;
          salePriceTargetId?: string;
          passengerCounts?: {
            adults: number;
            children: number;
            infants: number;
          };
        }
      >
    >,
    counts?: Readonly<Record<string, number>>,
    transaction?: Prisma.TransactionClient,
  ): Promise<{
    available: boolean;
    unavailableOfferIds: readonly string[];
    createdAllocationIds: readonly string[];
  }>;
  release(allocationIds: readonly string[]): Promise<void>;
  releaseContract(
    contractId: string,
    tx?: Prisma.TransactionClient,
  ): Promise<void>;
}

@Injectable()
export class SalesTicketsPublicAdapter implements SalesTicketAvailabilityPort {
  constructor(
    @Inject(TicketPublicService) private readonly catalog: TicketPublicService,
  ) {}
  reserveForTour(
    tourDepartureId: string,
    ...args: Parameters<SalesTicketAvailabilityPort['reserve']>
  ) {
    const [
      selections,
      branchId,
      contractId,
      seatCount,
      totals,
      counts,
      transaction,
    ] = args;
    return this.catalog.reserve(
      selections,
      branchId,
      contractId,
      seatCount,
      totals,
      counts,
      tourDepartureId,
      ...(transaction ? ([transaction] as const) : []),
    );
  }
  currentSelections(
    selections: readonly SalesTicketSelectionInput[],
    branchId: string,
  ) {
    return this.catalog.currentSelections(selections, branchId);
  }
  amend(
    tx: Prisma.TransactionClient,
    selections: readonly SalesTicketSelectionInput[],
    branchId: string,
    contractId: string,
    seatCount: number,
    counts?: Readonly<Record<string, number>>,
  ) {
    return this.catalog.amend(
      tx,
      selections,
      branchId,
      contractId,
      seatCount,
      counts,
    );
  }
  revalidate(
    offerIds: readonly string[],
    branchId: string,
    selections?: readonly SalesTicketSelectionInput[],
  ) {
    return this.catalog.revalidate(offerIds, branchId, selections);
  }
  reserve(
    selections: readonly SalesTicketSelectionInput[],
    branchId: string,
    contractId: string,
    seatCount: number,
    expectedTicketTotals?: Readonly<
      Record<
        string,
        {
          amount: string;
          currencyCode: string;
          salePriceTargetId?: string;
          passengerCounts?: {
            adults: number;
            children: number;
            infants: number;
          };
        }
      >
    >,
    counts?: Readonly<Record<string, number>>,
    transaction?: Prisma.TransactionClient,
  ) {
    return this.catalog.reserve(
      selections,
      branchId,
      contractId,
      seatCount,
      expectedTicketTotals,
      counts,
      undefined,
      transaction,
    );
  }
  release(allocationIds: readonly string[]) {
    return this.catalog.release(allocationIds);
  }
  releaseContract(contractId: string, tx?: Prisma.TransactionClient) {
    return this.catalog.releaseContract(contractId, tx);
  }
}

@Injectable()
export class AwaitingTicketCatalogPublicApi implements SalesTicketAvailabilityPort {
  async reserve(selections: readonly SalesTicketSelectionInput[]) {
    return {
      available: selections.length === 0,
      unavailableOfferIds: selections.map(({ offerId }) => offerId),
      createdAllocationIds: [],
    };
  }
  async release() {}
  async releaseContract() {}
  async revalidate(offerIds: readonly string[]) {
    return { available: offerIds.length === 0, unavailableOfferIds: offerIds };
  }
}

@Injectable()
export class SalesCustomersPublicAdapter {
  partyKinds(ids: readonly string[], actor: AuthenticatedActor) {
    return this.customers.salesPartyKinds(ids, actor);
  }

  constructor(
    @Inject(CustomerService) private readonly customers: CustomerService,
  ) {}

  async resolvePhone(customerId: string, actor: AuthenticatedActor) {
    try {
      const response = actor.permissions.includes('customers.sensitive.read')
        ? await this.customers.detail(
            customerId,
            actor,
            undefined,
            'customer-verification',
          )
        : await this.customers.maskedDetail(customerId, actor);
      const phones = response.data.contacts.filter(
        (contact) => contact.type === 'phone',
      );
      const phone = phones.find((contact) => contact.isPrimary) ?? phones[0];
      return phone?.value ?? phone?.maskedValue ?? null;
    } catch (error) {
      if (error instanceof NotFoundException) return null;
      throw error;
    }
  }

  async resolveSnapshot(customerId: string, actor: AuthenticatedActor) {
    const response = await this.customers.maskedDetail(customerId, actor);
    if (response.data.status !== 'active')
      throw new BadRequestException('مشتری انتخاب‌شده غیرفعال است.');
    return {
      id: response.data.id,
      displayName: response.data.displayName,
      ...(response.data.organizationId
        ? { organizationId: response.data.organizationId }
        : {}),
    };
  }

  async assertPassengers(
    passengers: readonly { customerId: string }[],
    actor: AuthenticatedActor,
  ) {
    for (const passenger of passengers) {
      const { data } = await this.customers.maskedDetail(
        passenger.customerId,
        actor,
      );
      if (
        data.status !== 'active' ||
        data.kind !== 'person' ||
        !data.roles.includes('passenger')
      )
        throw new BadRequestException({
          code: 'SALES_PASSENGER_INVALID',
          message:
            'هر مسافر باید شخص حقیقی فعال با نقش مسافر باشد؛ پرونده را در مشتریان بررسی کنید.',
        });
    }
  }
}
