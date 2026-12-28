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

// Convert once after occupancy and stay calculation. Keep source tariffs intact.
export function euroHotelPrice<
  T extends {
    currencyCode: string;
    hotelPurchase: string;
    hotelSale: string;
    currencyAmounts: {
      currencyCode: string;
      sale: string;
      purchase: string | null;
      commission: string;
      profit: string | null;
    }[];
  },
>(price: T, rate?: string | null): T {
  if (!rate || price.currencyCode !== 'USD') return price;
  const convert = euroMultiplier(rate);
  return {
    ...price,
    currencyCode: 'EUR',
    hotelPurchase: convert(price.hotelPurchase),
    hotelSale: convert(price.hotelSale),
    currencyAmounts: price.currencyAmounts.map((part) => {
      if (part.currencyCode !== 'USD') return part;
      const sale = convert(part.sale);
      const purchase = part.purchase === null ? null : convert(part.purchase);
      const commission = convert(part.commission);
      return {
        ...part,
        currencyCode: 'EUR',
        sale,
        purchase,
        commission,
        profit:
          purchase === null
            ? null
            : String(BigInt(sale) - BigInt(purchase) - BigInt(commission)),
      };
    }),
  };
}

export function euroMultiplier(rate: string) {
  if (!validUsdPerEur(rate)) throw Error('نرخ تبدیل دلار به یورو معتبر نیست.');
  const [integer = '0', fraction = ''] = rate.split('.');
  const multiplier = BigInt(integer + fraction);
  const scale = 10n ** BigInt(fraction.length);
  return (value: string) => {
    const [whole = '0', cents = ''] = value.split('.');
    const amount = BigInt(whole + cents);
    const divisor = scale * 10n ** BigInt(cents.length);
    return String((amount * multiplier + divisor - 1n) / divisor);
  };
}
