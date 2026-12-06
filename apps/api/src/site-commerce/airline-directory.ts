import { BadRequestException } from '@nestjs/common';
import type { AuthenticatedActor, MasterDataRecord } from '@nora/contracts';
import type { MasterDataService } from '../master-data/master-data.service';
import type { DocumentsService } from '../documents/documents.service';
import { attachAirlineLogos } from './airline-logos';

/** Public branding only; the caller must authorize the bound website first. */
export async function websiteAirlineDirectory(
  actor: AuthenticatedActor,
  references: Pick<MasterDataService, 'list'>,
  documents?: Pick<DocumentsService, 'previewWebsiteAirlineLogo'>,
  requestedPage?: number,
) {
  if (
    requestedPage !== undefined &&
    (!Number.isSafeInteger(requestedPage) ||
      requestedPage < 1 ||
      requestedPage > 32)
  )
    throw new BadRequestException();
  const pageSize = requestedPage === undefined ? 100 : 32;
  let total = 0;
  const rows = new Map<string, MasterDataRecord>();
  for (let page = requestedPage ?? 1; page <= (requestedPage ?? 10); page++) {
    const result = await references.list('airlines', {
      search: '',
      status: 'active',
      sortBy: 'name',
      sortDirection: 'asc',
      page,
      pageSize,
    });
    total = result.meta.total;
    if (result.meta.total > 1000) throw new BadRequestException();
    for (const row of result.data) {
      if (row.resource === 'airlines' && row.status === 'active')
        rows.set(row.id, row);
    }
    if (requestedPage !== undefined || page * pageSize >= total) break;
  }
  const airlines = [...rows.values()];
  const flights: { carrierName: string; carrierLogoUrl?: string }[] =
    airlines.map((row) => ({ carrierName: row.id }));
  const airlineLogos = documents
    ? await attachAirlineLogos(flights, async (id) => {
        const documentId = rows.get(id)?.attributes.logoFileReference;
        if (
          typeof documentId !== 'string' ||
          !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
            documentId,
          )
        )
          return;
        return documents.previewWebsiteAirlineLogo(
          { documentId, airlineId: id },
          actor,
        );
      })
    : [];
  return {
    version: 1,
    ...(requestedPage === undefined
      ? {}
      : { meta: { page: requestedPage, pageSize, total } }),
    data: airlines.map((row, index) => ({
      id: row.id,
      name: row.name,
      code: row.code,
      logoSha256: flights[index]?.carrierLogoUrl?.split('/').at(-1) ?? null,
    })),
    airlineLogos,
  };
}
