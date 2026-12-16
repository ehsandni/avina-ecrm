import {
  hotelAgeOn,
  type SalesContractDetail,
  type InsuranceCountryMappingV1,
  type SalesMoney,
} from '@nora/contracts';
import { insuranceContractTrip } from './contract-trip';

type Policy = {
  id: string;
  customerId: string | null;
  amount: { toString(): string } | null;
  currencyCode: string | null;
};

/** Read the synchronized provider tariff. Never trigger issuance while displaying sales. */
export function contractInsuranceCosts(
  contract: SalesContractDetail,
  country: InsuranceCountryMappingV1 | undefined,
  policies: readonly Policy[],
  allowIssuedQuoteFallback = true,
) {
  const { departureDate, durationDays } = insuranceContractTrip(
    {
      departureDate: new Date(contract.departureDate),
      returnNotBefore: contract.returnNotBefore
        ? new Date(contract.returnNotBefore)
        : null,
    },
    {
      serviceSelections: contract.servicesDetail,
      ticketSelections: contract.ticketSelections,
      hotelSelection: contract.hotelSelection,
    },
  );
  const result = new Map<
    string,
    { quoted: SalesMoney[]; issued: (SalesMoney & { id: string })[] }
  >();
  const services = contract.servicesDetail.filter(
    (s) => s.kind === 'INSURANCE' && s.metadata?.insuranceAgeSurcharge !== true,
  );
  for (const service of services) {
    const people = contract.passengersDetail.filter((p) =>
      p.serviceClientKeys.includes(service.clientKey),
    );
    if (!people.length) continue;
    const plan = country?.plans.find(
      (p) => p.masterPlanId === service.referenceId,
    );
    const quoted: SalesMoney[] = [];
    const issued: (SalesMoney & { id: string })[] = [];
    for (const person of people) {
      const age = hotelAgeOn(person.birthDate, departureDate);
      const rate =
        age === null
          ? undefined
          : plan?.rates.find(
              (r) =>
                r.minDays <= durationDays &&
                r.maxDays >= durationDays &&
                r.minAge <= age &&
                r.maxAge >= age,
            );
      const matches = policies.filter(
        (p) => p.customerId === person.customerId,
      );
      const policy =
        matches.length === 1 &&
        services.filter((s) => person.serviceClientKeys.includes(s.clientKey))
          .length === 1
          ? matches[0]
          : undefined;
      const cost =
        policy?.amount && policy.currencyCode
          ? {
              id: policy.id,
              amount: policy.amount.toString(),
              currencyCode: policy.currencyCode,
            }
          : null;
      if (cost) issued.push(cost);
      if (rate)
        quoted.push({ amount: rate.amount, currencyCode: rate.currencyCode });
      else if (cost && allowIssuedQuoteFallback) quoted.push(cost);
    }
    result.set(service.clientKey, {
      quoted: quoted.length === people.length ? quoted : [],
      issued: issued.length === people.length ? issued : [],
    });
  }
  return result;
}
