import { Injectable, Inject } from '@nestjs/common';
import {
  hotelAgeOn,
  salesBookedAgeCategory,
  type SalesPassengerInput,
  type CommissionBand,
  agencyRateFor,
  agencyCommissionFor,
  type AgencyRule,
  type AgencyGrade,
  type PricedCommissionPassenger,
} from '@nora/contracts';
import type { Prisma } from '@nora/database';
import { DatabaseService } from '../database/database.service';

export function agencyBand(
  person: Pick<
    SalesPassengerInput,
    'birthDate' | 'ageCategory' | 'accommodationKind' | 'childAgeBand'
  >,
  day: string,
): CommissionBand {
  const age = salesBookedAgeCategory(person, day);
  if (age === 'ADT') return 'adult';
  if (age === 'INF') return 'infant';
  if (age !== 'CHD') throw new Error('رده سنی مسافر نامعتبر است.');
  if (person.accommodationKind === 'CHILD_WITHOUT_BED') return 'childNoBed';
  if (person.accommodationKind === 'CHILD_WITH_BED') return 'childWithBed';
  if (person.childAgeBand)
    return person.childAgeBand === 'AGE_2_6' ? 'childNoBed' : 'childWithBed';
  return person.birthDate && (hotelAgeOn(person.birthDate, day) ?? 6) < 6
    ? 'childNoBed'
    : 'childWithBed';
}
type RateRow = Prisma.B2bCommissionRuleGetPayload<Record<string, never>>;
export function agencyRuleView(row: RateRow): AgencyRule {
  const date = (day: Date | null) => day?.toISOString().slice(0, 10) ?? null;
  return {
    id: row.id,
    version: row.version,
    enabled: row.enabled,
    grade: row.grade as AgencyRule['grade'],
    organizationId: row.organizationId,
    adult: row.adult.toFixed(0),
    childWithBed: row.childWithBed.toFixed(0),
    childNoBed: row.childNoBed.toFixed(0),
    infant: row.infant.toFixed(0),
    validFrom: date(row.validFrom),
    validTo: date(row.validTo),
    departureFrom: date(row.departureFrom),
    departureTo: date(row.departureTo),
    destinationId: row.destinationId,
    tourId: row.tourId,
  };
}
export function agencySaleDay(at = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Tehran',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(at);
}

@Injectable()
export class AgencyCommissionPublic {
  constructor(@Inject(DatabaseService) private readonly db: DatabaseService) {}
  /** Only takes trusted, resolved passenger fares from the pricing service. */
  async quote(
    organizationId: string,
    trip: {
      departure: string;
      destinationId?: string | undefined;
      tourId?: string | undefined;
    },
    passengers: readonly PricedCommissionPassenger[],
    tx: Prisma.TransactionClient = this.db.client,
  ) {
    const row = await tx.b2bCooperation.findUnique({
      where: { organizationId },
      select: { grade: true },
    });
    const grade = (row?.grade ?? 'NORMAL') as AgencyGrade;
    const rates =
      grade === 'NORMAL'
        ? []
        : await tx.b2bCommissionRule.findMany({
            where: {
              enabled: true,
              grade,
              organizationId: grade === 'CUSTOM' ? organizationId : null,
            },
          });
    const rate = agencyRateFor(rates.map(agencyRuleView), {
      ...trip,
      organizationId,
      grade,
      soldOn: agencySaleDay(),
    });
    return agencyCommissionFor(organizationId, passengers, rate);
  }
}
