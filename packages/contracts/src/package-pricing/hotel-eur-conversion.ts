import type { PackageTourHotelPurchaseRowV1 } from './index';

export function validUsdPerEur(rate: string): boolean {
  return /^\d{1,8}(?:\.\d{1,8})?$/.test(rate) && Number(rate) > 0;
}

export function hotelRateInEur(
  row: PackageTourHotelPurchaseRowV1,
  currency: string,
  rate?: string | null,
): PackageTourHotelPurchaseRowV1 {
  if (!rate || !validUsdPerEur(rate)) return row;
  const convert = (amount: string) => {
    const [whole = '', fractional = ''] = amount.split('.');
    const [rateWhole = '', rateFractional = ''] = rate.split('.');
    const numerator =
      BigInt(whole + fractional) * 10n ** BigInt(rateFractional.length + 8);
    const denominator =
      BigInt(rateWhole + rateFractional) * 10n ** BigInt(fractional.length);
    const units = (numerator + denominator / 2n) / denominator;
    const digits = units.toString().padStart(9, '0');
    return digits.slice(0, -8) + '.' + digits.slice(-8);
  };
  const usd = (row.currencyCode ?? currency) === 'USD';
  return {
    ...row,
    ...(usd
      ? {
          currencyCode: 'EUR',
          basePerNight: row.basePerNight
            ? convert(row.basePerNight)
            : row.basePerNight,
        }
      : {}),
    roomRates: row.roomRates.map((room) => ({
      ...room,
      ...(room.occupancyRates
        ? {
            occupancyRates: room.occupancyRates.map((tariff) =>
              tariff.currencyCode !== 'USD'
                ? tariff
                : {
                    ...tariff,
                    currencyCode: 'EUR',
                    amount: convert(tariff.amount),
                    ...(tariff.manualPricing
                      ? {
                          manualPricing: {
                            ...tariff.manualPricing,
                            baseAmount: convert(
                              tariff.manualPricing.baseAmount,
                            ),
                          },
                        }
                      : {}),
                  },
            ),
          }
        : {}),
    })),
  };
}
