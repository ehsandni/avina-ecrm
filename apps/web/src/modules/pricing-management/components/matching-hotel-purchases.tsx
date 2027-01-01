import { tourHotelCheckIn } from '@nora/contracts';
import type { PackageTourCostGridV1 } from '@nora/contracts';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/surfaces';

export function MatchingHotelPurchases({
  grid,
  selectedId,
  disabled,
  onSelect,
}: {
  grid: PackageTourCostGridV1;
  selectedId: string;
  disabled: boolean;
  onSelect: (id: string) => void;
}) {
  return (
    <Card className="grid gap-3 p-5">
      <h2 className="text-lg font-black">بسته‌های خرید منطبق با تاریخ سفر</h2>
      <p className="text-sm text-muted-foreground">
        <bdi dir="ltr">{tourHotelCheckIn(grid.tour)}</bdi> تا{' '}
        <bdi dir="ltr">{grid.tour.endsOn}</bdi> · {grid.nights} شب
      </p>
      <ul className="grid max-h-96 gap-3 overflow-y-auto md:grid-cols-2">
        {grid.purchaseBatches.map((item) => {
          const stays = item.registeredHotelRates?.rates[0]?.stays;
          const selected = item.id === selectedId;
          const hotels =
            stays?.map((stay) => stay.hotelName) ??
            item.rows.map((row) => row.hotelName);
          const route = stays
            ?.map((stay) => {
              const nights =
                (Date.parse(stay.checkOut) - Date.parse(stay.checkIn)) /
                86400000;
              return [stay.cityName, nights, 'شب'].join(' ');
            })
            .join(' + ');
          const firstDouble =
            item.registeredHotelRates?.rates.find(
              (rate) => rate.kind === 'DBL',
            ) ??
            item.rows[0]?.roomRates
              .flatMap((room) => room.occupancyRates ?? [])
              .find(
                (rate) =>
                  rate.amountBasis === 'PERSON_STAY' &&
                  rate.composition === 'DBL',
              );
          return (
            <li
              key={item.id}
              className={`grid content-between gap-2 rounded-xl border p-3 text-sm ${selected ? 'border-primary bg-primary/5' : 'border-border'}`}
            >
              <div className="flex flex-wrap items-center gap-2">
                <strong>
                  {item.flexibleNights ? 'تاریخ دلخواه در بازه' : 'نرخ ثبت‌شده'}
                </strong>
                {item.flexibleNights && <span>· {item.flexibleNights} شب</span>}
                <bdi dir="ltr">
                  {item.checkIn} — {item.checkOut}
                </bdi>
              </div>
              {route && <div>{route}</div>}
              <div className="truncate" title={hotels.join(' / ')}>
                <bdi>{hotels.slice(0, 3).join(' / ')}</bdi>
                {hotels.length > 3 && ' …'}
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                {firstDouble && item.flexibleNights ? (
                  <span>
                    نمونهٔ دوتخته ·{' '}
                    <bdi dir="ltr">
                      {'total' in firstDouble
                        ? firstDouble.total
                        : firstDouble.amount}{' '}
                      {firstDouble.currencyCode}
                    </bdi>
                  </span>
                ) : (
                  <bdi>{item.currencyCode}</bdi>
                )}
                <Button
                  type="button"
                  variant={selected ? 'primary' : 'outline'}
                  aria-pressed={selected}
                  disabled={disabled || selected}
                  onClick={() => onSelect(item.id)}
                >
                  {selected ? 'انتخاب شده' : 'استفاده از نرخ این بسته'}
                </Button>
              </div>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}
