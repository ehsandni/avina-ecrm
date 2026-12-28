import { groupSaleTargets } from './sale-targets';
import { pricingFlightDate } from './ticket-pricing-display';
import { currencySymbol } from '@/lib/currency-symbol';
import type { TicketOfferV1, TicketSalePriceTargetV1 } from '@nora/contracts';
import { netTicketPrice, type TicketPriceRow } from './ticket-price-rows';

function flightFields(
  offer: TicketOfferV1 | undefined,
  cities: Record<string, string>,
  cityCountries: Record<string, string> = {},
) {
  if (!offer) return ['', '', '', '', '', '', '', ''];
  return [
    offer.carrierName,
    offer.serviceNumber,
    cities[offer.originId] ?? offer.originId,
    cities[offer.destinationId] ?? offer.destinationId,
    pricingFlightDate(offer, cityCountries, true),
    offer.remainingCapacity.toLocaleString('fa-IR'),
    offer.cabinClassCode,
    offer.status === 'ACTIVE' ? 'فعال' : 'متوقف',
  ];
}

export function ticketPriceExportRows(
  rows: readonly TicketPriceRow[],
  targets: readonly TicketSalePriceTargetV1[],
  cities: Record<string, string>,
  cityCountries: Record<string, string> = {},
) {
  const activeTargets = [...groupSaleTargets(targets).values()];
  const headers = [
    'نوع بلیت',
    'مسیر',
    'ایرلاین رفت',
    'شماره پرواز رفت',
    'مبدأ رفت',
    'مقصد رفت',
    'زمان حرکت رفت',
    'ظرفیت باقی‌مانده رفت',
    'کلاس رفت',
    'وضعیت رفت',
    'ایرلاین برگشت',
    'شماره پرواز برگشت',
    'مبدأ برگشت',
    'مقصد برگشت',
    'زمان حرکت برگشت',
    'ظرفیت باقی‌مانده برگشت',
    'کلاس برگشت',
    'وضعیت برگشت',
    'قیمت پایه',
    'ارز',
    'کمیسیون مجموعه ٪',
    'قیمت مجموعه',
    ...activeTargets.flatMap((target) => [
      `کمیسیون ${target.name} ٪`,
      `قیمت ${target.name}`,
    ]),
  ];
  return [
    headers,
    ...rows.map((row) => {
      const path = `${cities[row.offer.originId] ?? row.offer.originId} ← ${cities[row.offer.destinationId] ?? row.offer.destinationId}`;
      const baseAmount = row.base?.amount ?? '';
      const baseCurrency = currencySymbol(row.base?.currencyCode);
      const commission = (targetId: string | null) =>
        row.offer.saleCommissions?.find(
          (item) =>
            item.returnOfferId === row.returnOfferId &&
            item.salePriceTargetId === targetId,
        );
      const direct = commission(null);
      const priceFor = (targetId: string) => {
        const saved = commission(targetId);
        const legacy = !row.returnOfferId
          ? row.offer.targetedStandaloneSalePrices?.find(
              (item) => item.salePriceTarget.id === targetId,
            )
          : undefined;
        if (saved)
          return [
            saved.percent,
            saved.isHidden || Number(saved.percent) === 100
              ? 'عدم نمایش'
              : `${saved.amount} ${currencySymbol(saved.currencyCode)}`,
          ];
        if (legacy)
          return [
            '—',
            `${legacy.amount} ${currencySymbol(legacy.currencyCode)}`,
          ];
        const amount = row.base ? netTicketPrice(row.base.amount, '0') : '';
        return amount ? ['0', `${amount} ${baseCurrency}`] : ['', ''];
      };
      return [
        row.returnOfferId ? 'رفت‌وبرگشت' : 'یک‌طرفه',
        path,
        ...flightFields(row.offer, cities, cityCountries),
        ...flightFields(row.returning, cities, cityCountries),
        baseAmount,
        baseCurrency,
        direct?.percent ?? (row.base ? '0' : ''),
        direct
          ? direct.isHidden || Number(direct.percent) === 100
            ? 'عدم نمایش'
            : `${direct.amount} ${currencySymbol(direct.currencyCode)}`
          : row.base
            ? `${netTicketPrice(row.base.amount, '0') ?? ''} ${baseCurrency}`.trim()
            : '',
        ...activeTargets.flatMap((group) => {
          const target = group.byBranch.get(row.offer.branchId);
          return target ? priceFor(target.id) : ['', ''];
        }),
      ];
    }),
  ];
}
