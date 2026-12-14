import type { TicketLayoutAirline } from '@/components/travel/flight-ticket-layout';
const key = (value: string) =>
  value
    .normalize('NFKC')
    .toLocaleLowerCase()
    .replaceAll('ي', 'ی')
    .replaceAll('ك', 'ک')
    .replace(/[^\p{L}\p{N}]/gu, '');
export async function readTicketAirlineMarks(
  names: readonly string[],
  get: (path: string) => Promise<Response>,
): Promise<Record<string, TicketLayoutAirline>> {
  const marks: Record<string, TicketLayoutAirline> = {};
  await Promise.all(
    [...new Set(names)].map(async (name) => {
      try {
        const response = await get(
          '/master-data/airlines?' +
            new URLSearchParams({
              search: name,
              status: 'active',
              page: '1',
              pageSize: '25',
            }),
        );
        if (!response.ok) return;
        type Item = {
          id: string;
          name: string;
          code: string;
          attributes: { englishName?: string; logoFileReference?: string };
        };
        const matches = (item: Item) =>
          [item.name, item.code, item.attributes.englishName].some(
            (value) => typeof value === 'string' && key(value) === key(name),
          );
        let item = ((await response.json()) as { data: Item[] }).data?.find(
          matches,
        );
        if (!item) {
          const fallback = await get(
            '/master-data/airlines?status=active&page=1&pageSize=100',
          );
          if (fallback.ok) {
            const { data = [] } = (await fallback.json()) as { data?: Item[] };
            item = data.find(matches);
            if (!item) {
              // Workbook carrier names sometimes omit the suffix used in ERP.
              const shortName = (value: string) =>
                key(value)
                  .replace(/^(?:هواپیمایی|شرکتهواپیمایی)/u, '')
                  .replace(/(?:airlines?|airways|ایرلاینز?|ایرویز|ایر)$/u, '');
              const short = shortName(name);
              const candidates =
                short.length >= 3
                  ? data.filter((entry) =>
                      [entry.name, entry.attributes.englishName].some(
                        (value) => value && shortName(value) === short,
                      ),
                    )
                  : [];
              if (candidates.length === 1) item = candidates[0];
            }
          }
        }
        if (!item) return;
        marks[name] = {
          name: item.attributes.englishName || item.name,
          code: item.code,
        };
        const logo = await get(`/master-data/airlines/${item.id}/logo`);
        const mime = logo.headers.get('content-type')?.split(';')[0];
        if (
          !logo.ok ||
          !mime ||
          !['image/png', 'image/jpeg', 'image/webp'].includes(mime)
        )
          return;
        const bytes = new Uint8Array(await logo.arrayBuffer());
        if (!bytes.length || bytes.length > 5000000) return;
        let binary = '';
        for (let offset = 0; offset < bytes.length; offset += 8192)
          binary += String.fromCharCode(
            ...bytes.subarray(offset, offset + 8192),
          );
        marks[name]!.logoDataUrl = `data:${mime};base64,${btoa(binary)}`;
      } catch {
        /* Preserve the actual carrier name if its image is unavailable. */
      }
    }),
  );
  return marks;
}
