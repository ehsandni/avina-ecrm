import { MoneyInput, formatSalesMoney } from '@/components/ui/money-input';
import {
  moneyUnits,
  type FloatingTourGroup,
  type FloatingTourSaleRow,
} from '@nora/contracts';
import { floatingFlightClock } from '@/modules/sales/model/floating-flight-times';

export const charterExcelPriceGroups = [
  ['double', 'دو تخته'],
  ['single', 'یک تخته'],
  ['extra', 'تخت اضافه'],
  ['childBed', 'کودک با تخت'],
  ['childNoBed', 'کودک بدون تخت'],
  ['infant', 'نوزاد'],
] as const;
export function FloatingPriceRows({
  rows,
  showSource = false,
  exactMoney = false,
  priceInput,
}: {
  rows: FloatingTourSaleRow[];
  showSource?: boolean;
  exactMoney?: boolean;
  priceInput?: (
    row: number,
    group: FloatingTourGroup,
    index: number,
    amount: string,
  ) => {
    value: string;
    onChange: (value: string) => void;
    disabled: boolean;
  };
}) {
  const amount = (items: { currency: string; amount: string }[] | undefined) =>
    items
      ?.map((m) => {
        if (exactMoney) return `${formatSalesMoney(m.amount)} ${m.currency}`;
        const unit = m.currency === 'IRR' ? 100000n : 10000n;
        const rounded = (moneyUnits(m.amount) + unit - 1n) / unit;
        return `${rounded.toLocaleString('en-US')} ${m.currency === 'IRR' ? 'IRT' : m.currency}`;
      })
      .join(' + ') || '—';
  return (
    <div className="overflow-auto">
      <table className="w-full min-w-[1000px] text-sm">
        <thead>
          <tr>
            {[
              ...(showSource ? ['ردیف اکسل'] : []),
              'تاریخ حرکت',
              'تاریخ برگشت',
              'تعداد شب',
              'هتل و اتاق',
              ...charterExcelPriceGroups.map((g) => g[1]),
              'کمیسیون',
            ].map((h) => (
              <th className="p-3" key={h}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr className="border-t" key={i}>
              {showSource && (
                <td className="p-3">{row.sourceRows.join('، ')}</td>
              )}
              <td className="p-3" dir="ltr">
                {row.startsOn ?? '—'}
              </td>
              <td className="p-3" dir="ltr">
                {row.endsOn ?? '—'}
              </td>
              <td>{row.nights}</td>
              <td>
                {row.stays.map((s) => (
                  <div key={s.hotelId}>
                    {s.hotelName} · {s.room} · {s.service} · {s.nights}
                  </div>
                ))}
                {row.flightSchedule && (
                  <div className="mt-2 space-y-1 text-xs">
                    {(
                      [
                        ['پرواز رفت', row.flightSchedule.outbound],
                        ['پرواز برگشت', row.flightSchedule.inbound],
                      ] as const
                    ).map(([label, leg]) => (
                      <div key={label}>
                        {label} · {leg.carrierName} · {leg.serviceNumber} ·{' '}
                        <bdi>
                          {leg.originAirport.code} →{' '}
                          {leg.destinationAirport.code}{' '}
                          {floatingFlightClock(leg.departureAt)}–
                          {floatingFlightClock(leg.arrivalAt)}
                        </bdi>
                      </div>
                    ))}
                  </div>
                )}
              </td>
              {charterExcelPriceGroups.map(([g, label]) => (
                <td className="p-3" dir="ltr" key={g}>
                  {priceInput && row.prices[g]?.length
                    ? row.prices[g]!.map((money, index) => {
                        const input = priceInput(i, g, index, money.amount);
                        return (
                          <label
                            className="flex items-center gap-1"
                            key={money.currency}
                          >
                            <MoneyInput
                              className="min-w-36"
                              aria-label={
                                label +
                                ' · ' +
                                money.currency +
                                ' · ' +
                                row.sourceRows.join('، ')
                              }
                              inputMode="decimal"
                              value={input.value}
                              disabled={input.disabled}
                              onValueChange={input.onChange}
                            />
                            {money.currency}
                          </label>
                        );
                      })
                    : amount(row.prices[g])}
                </td>
              ))}
              <td dir="ltr">{amount(row.commission)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
