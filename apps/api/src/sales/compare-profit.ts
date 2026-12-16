import {
  moneyDecimal,
  type SalesContractProfitV1,
  type SalesListProfit,
} from '@nora/contracts';

// Aggregated amounts can be negative and wider than an individual input amount.
function units(amount: string) {
  const [whole, fraction = ''] = amount.split('.');
  return BigInt(whole + fraction.padEnd(4, '0'));
}

function margin(profit: bigint | null, sales: bigint) {
  if (profit === null || sales <= 0n) return null;
  const magnitude = profit < 0n ? -profit : profit;
  const hundredths = (magnitude * 10000n + sales / 2n) / sales;
  return moneyDecimal(hundredths * (profit < 0n ? -100n : 100n));
}

export function compareProfit(
  actual: SalesContractProfitV1,
  forecast: SalesListProfit['forecast'],
): SalesContractProfitV1 {
  const rows = new Map(actual.totals.map((row) => [row.currencyCode, row]));
  const estimates = new Map(
    forecast?.map((row) => [row.currencyCode, units(row.amount)]),
  );
  for (const currencyCode of estimates.keys()) {
    if (!rows.has(currencyCode))
      rows.set(currencyCode, {
        currencyCode,
        salesAmount: '0',
        purchaseAmount: '0',
        profitAmount: actual.complete ? '0' : null,
      });
  }
  return {
    ...actual,
    totals: [...rows.values()].map((row) => {
      const sales = units(row.salesAmount);
      const initial = forecast ? (estimates.get(row.currencyCode) ?? 0n) : null;
      const final = row.profitAmount === null ? null : units(row.profitAmount);
      return {
        ...row,
        comparison: {
          initialPurchaseAmount:
            initial === null ? null : moneyDecimal(sales - initial),
          initialProfitAmount: initial === null ? null : moneyDecimal(initial),
          initialMarginPercent: margin(initial, sales),
          actualMarginPercent: margin(final, sales),
          profitDifference:
            initial === null || final === null
              ? null
              : moneyDecimal(final - initial),
        },
      };
    }),
  };
}
