import {
  hotelStayPriceKinds,
  packageRoomTitle,
  type CombinedHotelQuoteV1,
} from '@nora/contracts';

export function PublishedCombinedHotelRates({
  quotes,
}: {
  quotes: readonly CombinedHotelQuoteV1[];
}) {
  const columns = hotelStayPriceKinds.filter((kind) =>
    quotes.some((quote) => quote.kind === kind),
  );
  const groups = new Map<string, CombinedHotelQuoteV1[]>();
  for (const quote of quotes) {
    const key = quote.definition.hotelGroupId ?? quote.definition.id;
    const group = groups.get(key) ?? [];
    group.push(quote);
    groups.set(key, group);
  }
  const hasOtherRooms = quotes.some((quote) => !quote.kind);

  function prices(entries: CombinedHotelQuoteV1[]) {
    return entries.length
      ? entries.map((quote) => (
          <div key={quote.definition.id}>
            {!quote.kind && <div>{packageRoomTitle(quote.roomCode)}</div>}
            <bdi dir="ltr">
              {(quote.personSale ?? quote.prices)
                .map(({ amount, currencyCode }) => currencyCode + ' ' + amount)
                .join(' + ')}
            </bdi>
          </div>
        ))
      : '—';
  }

  return (
    <div className="overflow-x-auto rounded-xl border border-border">
      <table className="w-full text-sm">
        <thead className="bg-muted">
          <tr>
            <th scope="col" className="p-3 text-start">
              هتل‌ها
            </th>
            {columns.map((kind) => (
              <th
                scope="col"
                key={kind}
                className="whitespace-nowrap p-3 text-start"
              >
                {kind}
              </th>
            ))}
            {hasOtherRooms && (
              <th scope="col" className="p-3 text-start">
                نوع اتاق
              </th>
            )}
          </tr>
        </thead>
        <tbody>
          {[...groups].map(([key, group]) => (
            <tr key={key} className="border-t border-border">
              <th scope="row" className="min-w-52 p-3 text-start font-semibold">
                <bdi>
                  {group[0]!.stays.map((stay) => stay.hotelName).join(' + ')}
                </bdi>
              </th>
              {columns.map((kind) => (
                <td key={kind} className="whitespace-nowrap p-3 tabular-nums">
                  {prices(group.filter((quote) => quote.kind === kind))}
                </td>
              ))}
              {hasOtherRooms && (
                <td className="p-3 tabular-nums">
                  {prices(group.filter((quote) => !quote.kind))}
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
