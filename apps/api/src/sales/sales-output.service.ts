import { PackageTourPricingService } from '../package-pricing/package-tour-pricing.service';
import { publishedSaleTotals, type SalesContractDetail } from '@nora/contracts';
import { ContractCompanyScope } from '../sales/contract-company-scope.public';
import { Optional } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { ConflictException, Inject, Injectable } from '@nestjs/common';
import type {
  AuthenticatedActor,
  SalesContractOutputV1,
} from '@nora/contracts';
import { CustomerService } from '../customers/customer.service';
import { IamFinanceDirectory } from '../iam/iam-finance-directory';
import { LegalEntitiesService } from '../legal-entities/legal-entities.service';
import { SalesService } from './sales.service';
import { SalesRepository } from './sales.repository';

@Injectable()
export class SalesOutputService {
  constructor(
    @Inject(SalesService) private readonly sales: SalesService,
    @Inject(SalesRepository) private readonly repository: SalesRepository,
    @Inject(CustomerService) private readonly customers: CustomerService,
    @Inject(LegalEntitiesService)
    private readonly legalEntities: LegalEntitiesService,
    @Inject(IamFinanceDirectory)
    private readonly identities: IamFinanceDirectory,
    @Optional()
    @Inject(ContractCompanyScope)
    private readonly companyScope?: ContractCompanyScope,
    @Optional()
    @Inject(PackageTourPricingService)
    private readonly pricing?: PackageTourPricingService,
  ) {}
  private async restoreFares(
    contract: SalesContractDetail,
    actor: AuthenticatedActor,
  ) {
    const services = contract.servicesDetail;
    const source = services?.find((s) => s.metadata?.packagePublishedSale);
    if (
      !source ||
      !this.pricing ||
      !contract.hotelSelection?.rooms?.length ||
      contract.passengersDetail.some((p) => p.agreedPrices?.length) ||
      services.some((s) => s.metadata?.passengerTotalPricesV1)
    )
      return contract;
    try {
      const raw = source.metadata?.publishedPassengerFaresV1;
      const saved = typeof raw === 'string' ? JSON.parse(raw) : {};
      const guests = contract.passengersDetail.filter((p) =>
        p.serviceClientKeys.includes(contract.hotelSelection!.serviceClientKey),
      );
      if (!guests.length || guests.every((p) => saved?.[p.customerId]?.length))
        return contract;
      const fares = await this.pricing.documentPassengerFares(
        {
          customerId: contract.customerId,
          tripType: contract.tripType,
          originId: contract.originId,
          destinationId: contract.destinationId,
          departureDate: contract.departureDate,
          hotelSelection: contract.hotelSelection,
          priceComponents: contract.priceComponents,
          services,
          passengers: contract.passengersDetail,
        },
        actor,
        contract.branchId,
      );
      if (!fares || !guests.every((p) => fares[p.customerId]?.length))
        return contract;
      for (const guest of guests) {
        const previous = saved?.[guest.customerId];
        if (
          previous?.length &&
          JSON.stringify(publishedSaleTotals([{ prices: previous }])) !==
            JSON.stringify(
              publishedSaleTotals([{ prices: fares[guest.customerId]! }]),
            )
        )
          return contract;
      }
      return {
        ...contract,
        servicesDetail: services.map((s) =>
          s === source
            ? {
                ...s,
                metadata: {
                  ...s.metadata,
                  publishedPassengerFaresV1: JSON.stringify(fares),
                },
              }
            : s,
        ),
      };
    } catch {
      // An unavailable or incompatible historical publication cannot block printing.
      return contract;
    }
  }

  async prepare(
    id: string,
    actor: AuthenticatedActor,
    traceId?: string,
    mode?: 'reservation-preview' | 'sales-preview',
  ): Promise<{ data: SalesContractOutputV1 }> {
    // The authoritative row-read policy also authorizes this document's output.
    const { data: contract } = await this.sales.detail(id, actor);
    if (
      ['DRAFT', 'PENDING_CONFIRMATION'].includes(contract.status) &&
      mode !== 'sales-preview' &&
      !(
        mode === 'reservation-preview' &&
        actor.permissions.includes('reservations.read') &&
        actor.branchIds.includes(contract.branchId)
      )
    )
      throw new ConflictException(
        'قرارداد را پیش از تهیه خروجی نهایی تأیید کنید.',
      );
    const { data: context } = this.companyScope
      ? {
          data: {
            isAggregate: false,
            legalEntity: await this.companyScope.owner(id),
          },
        }
      : await this.legalEntities.current(actor);
    if (context.isAggregate || !context.legalEntity)
      throw new ConflictException(
        'برای خروجی، یک شرکت مشخص را از بالای صفحه انتخاب کنید.',
      );
    const { data: branding } = await this.legalEntities.branding(
      context.legalEntity.id,
      actor,
    );
    // Derived only after Sales row authorization, and used only for this
    // document's buyer/passenger projections (including read-all managers).
    const documentActor: AuthenticatedActor = {
      ...actor,
      branchIds: [...new Set([...actor.branchIds, contract.branchId])],
      permissions: [
        ...new Set<AuthenticatedActor['permissions'][number]>([
          ...actor.permissions,
          'sales.export',
        ]),
      ],
    };
    const { data: customer } = await this.customers.maskedDetail(
      contract.customerId,
      documentActor,
    );
    const passengerNames = await Promise.all(
      (contract.passengersDetail ?? []).map(async (passenger) => {
        const person = await this.customers.salesOutputIdentity(
          passenger.customerId,
          documentActor,
          traceId,
        );
        return {
          ...passenger,
          displayNameSnapshot:
            person.passportName ||
            person.displayName ||
            passenger.displayNameSnapshot,
          birthDate: person.birthDate ?? passenger.birthDate,
        };
      }),
    );
    const owner = await this.identities.documentOwnerName(contract.ownerUserId);
    const output: SalesContractOutputV1 = {
      version: 1,
      generatedAt: new Date().toISOString(),
      contract: {
        ...(await this.restoreFares(contract, documentActor)),
        passengersDetail: passengerNames,
      },
      ownerName: owner?.displayName ?? null,
      customer: {
        kind: customer.kind,
        address:
          contract.buyerContact?.address ??
          customer.addresses.find((a) => a.isPrimary)?.label ??
          null,
        phone: contract.buyerContact?.phone ?? null,
        landline: contract.buyerContact?.landline ?? null,
        postalCode: contract.buyerContact?.postalCode ?? null,
      },
      company: {
        id: branding.legalEntityId,
        code: branding.code,
        persianName: branding.persianName,
        latinName: branding.latinName,
        website: branding.website,
        brandingVersion: branding.version,
      },
    };
    await this.repository.recordOutputPreview(
      contract.id,
      {
        userId: actor.userId,
        branchId: contract.branchId,
        ...(traceId ? { traceId } : {}),
      },
      {
        templateVersion: 'travel-services-v1',
        contractVersion: contract.version,
        generatedAt: output.generatedAt,
        company: output.company,
        fingerprint: createHash('sha256')
          .update(JSON.stringify(output))
          .digest('hex'),
        officialIssuance: false,
      },
    );
    return { data: output };
  }
}
