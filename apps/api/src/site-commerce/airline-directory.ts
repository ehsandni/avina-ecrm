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
) {
  const rows = new Map<string, MasterDataRecord>();
  for (let page = 1; page <= 10; page++) {
    const result = await references.list('airlines', {
      search: '',
      status: 'active',
      sortBy: 'name',
      sortDirection: 'asc',
      page,
      pageSize: 100,
    });
    if (result.meta.total > 1000) throw new BadRequestException();
    for (const row of result.data) {
      if (row.resource === 'airlines' && row.status === 'active')
        rows.set(row.id, row);
    }
    if (page * 100 >= result.meta.total) break;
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
    data: airlines.map((row, index) => ({
      id: row.id,
      name: row.name,
      code: row.code,
      logoSha256: flights[index]?.carrierLogoUrl?.split('/').at(-1) ?? null,
    })),
    airlineLogos,
  };
}
