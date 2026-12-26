import { formFeedback } from '@/lib/form-feedback';
import type { MasterDataRecord, MasterDataResource } from '@nora/contracts';
import { masterDataApi } from '@/modules/master-data/api/client';
import { rateRequest } from './controls';
import {
  buildBulkPacks,
  bulkOperationKey,
  exactReference,
  importRoomReference,
  planOccupancyBatch,
} from './occupancy-bulk';
import type { ImportedOccupancy } from './occupancy-import';
import { loadPackDirectory } from './existing-packs-model';
import { matrixTarget, planOccupancyReimport } from './occupancy-reimport';
import type { PackDetail } from './packs-workspace';

export async function allImportReferences(
  resource: MasterDataResource,
  cityId?: string,
) {
  const records: MasterDataRecord[] = [];
  let total: number | undefined;
  for (let page = 1; page <= 100; page++) {
    const result = await masterDataApi.list(resource, {
      search: '',
      status: 'all',
      sortBy: 'name',
      sortDirection: 'asc',
      page,
      pageSize: 100,
      ...(cityId ? { cityId } : {}),
    });
    if (total !== undefined && total !== result.meta.total)
      throw Error('فهرست اطلاعات پایه حین خواندن تغییر کرد؛ دوباره تلاش کنید.');
    total = result.meta.total;
    for (const record of result.data) {
      if (records.some((r) => r.id === record.id))
        throw Error('فهرست اطلاعات پایه تکراری یا ناقص است.');
      if (cityId && record.attributes.cityId !== cityId)
        throw Error('هتل خارج از شهر انتخاب‌شده برگردانده شد.');
      records.push(record);
    }
    if (records.length === total) return records;
    if (!result.data.length || records.length > total) break;
  }
  throw Error('فهرست اطلاعات پایه کامل خوانده نشد؛ ثبت انجام نمی‌شود.');
}

export async function registerOccupancyBatch(input: {
  rows: readonly ImportedOccupancy[];
  closedPeriods?: readonly { checkIn: string; checkOut: string }[];
  branchId: string;
  cityId: string;
  countryId: string;
  actorId: string;
  permissions: readonly string[];
  onProgress: (message: string) => void;
  onSaved: () => void;
  onWrite?: () => void;
}) {
  const { onProgress } = input;
  const closed = input.closedPeriods ?? [];
  const plan = planOccupancyBatch(input.rows, closed.length > 0);
  // Prove payload limits before creating any references. UUID lengths are fixed.
  const fakeId = '00000000-0000-4000-8000-000000000000';
  buildBulkPacks(
    plan,
    input.branchId,
    input.cityId,
    fakeId,
    new Map([...plan.hotelNames].map((name) => [name, fakeId])),
    new Map([...plan.capacities.keys()].map((name) => [name, fakeId])),
  );
  if (!input.permissions.includes('master_data.read'))
    throw Error('برای تطبیق هتل و اتاق، دسترسی خواندن اطلاعات پایه لازم است.');
  const city = (await masterDataApi.detail('cities', input.cityId)).data;
  if (city.status !== 'active' || city.attributes.countryId !== input.countryId)
    throw Error('کشور و شهر انتخاب‌شده معتبر نیستند.');
  onProgress('تطبیق همه هتل‌ها و اتاق‌ها با اطلاعات پایه…');
  const hotels = await allImportReferences('hotels', input.cityId);
  const roomTypes = await allImportReferences('room-types');
  const hotelMap = new Map<string, MasterDataRecord>();
  const roomMap = new Map<string, MasterDataRecord>();
  for (const name of plan.hotelNames) {
    const existing = exactReference(hotels, name);
    if (existing && existing.attributes.isSaleableReference !== true)
      throw Error(`هتل «${name}» برای فروش فعال نیست؛ خودکار تغییر نمی‌کند.`);
    if (existing) {
      const detail = (await masterDataApi.detail('hotels', existing.id)).data;
      if (
        detail.id !== existing.id ||
        detail.status !== 'active' ||
        detail.attributes.cityId !== input.cityId ||
        detail.attributes.isSaleableReference !== true
      )
        throw Error(`وضعیت هتل ${name} تغییر کرده است.`);
      hotelMap.set(name, detail);
    }
  }
  for (const name of plan.capacities.keys()) {
    const existing = importRoomReference(roomTypes, name);
    if (existing) roomMap.set(name, existing);
  }
  const roomForHotel = (hotel: MasterDataRecord | undefined, name: string) =>
    importRoomReference(
      roomTypes,
      name,
      String(hotel?.attributes.roomTypeIds ?? '')
        .split(',')
        .filter(Boolean),
    ) ?? roomMap.get(name);
  const hotelRoomIds = new Map<string, Map<string, string>>();
  const needsCreate =
    hotelMap.size !== plan.hotelNames.size ||
    roomMap.size !== plan.capacities.size;
  if (needsCreate && !input.permissions.includes('master_data.create'))
    throw Error('برای ساخت موارد جدید، دسترسی ایجاد اطلاعات پایه لازم است.');
  const linksNeeded = [...plan.hotelNames].some((name) => {
    const hotel = hotelMap.get(name);
    const ids = String(hotel?.attributes.roomTypeIds ?? '').split(',');
    const names = new Set(
      plan.groups.flatMap((g) => [...(g.hotels.get(name)?.keys() ?? [])]),
    );
    return (
      hotel &&
      [...names].some((n) => !ids.includes(roomForHotel(hotel, n)?.id ?? ''))
    );
  });
  if (linksNeeded && !input.permissions.includes('master_data.update'))
    throw Error(
      'برای اتصال اتاق جدید به هتل موجود، دسترسی ویرایش اطلاعات پایه لازم است.',
    );
  // No deletion/rollback: accepted references and packs survive a partial failure.
  for (const [name, capacity] of plan.capacities) {
    if (!roomMap.has(name)) {
      onProgress(`ایجاد نوع اتاق: ${name}`);
      roomMap.set(
        name,
        (
          await masterDataApi.create(
            'room-types',
            {
              values: { name, referenceCapacity: capacity },
            },
            'defer',
          )
        ).data,
      );
      input.onWrite?.();
    }
  }
  for (const name of plan.hotelNames) {
    let hotel = hotelMap.get(name);
    const names = [
      ...new Set(
        plan.groups.flatMap((g) => [...(g.hotels.get(name)?.keys() ?? [])]),
      ),
    ];
    const chosen = new Map(names.map((n) => [n, roomForHotel(hotel, n)!.id]));
    let needed = new Set(chosen.values());
    if (!hotel) {
      onProgress(`ایجاد هتل در شهر انتخاب‌شده: ${name}`);
      hotel = (
        await masterDataApi.create(
          'hotels',
          {
            values: {
              name,
              cityId: input.cityId,
              isSaleableReference: 'true',
              roomTypeIds: [...needed],
            },
          },
          'defer',
        )
      ).data;
      input.onWrite?.();
    } else {
      const detail = (await masterDataApi.detail('hotels', hotel.id)).data;
      if (
        detail.id !== hotel.id ||
        detail.status !== 'active' ||
        detail.attributes.cityId !== input.cityId ||
        detail.attributes.isSaleableReference !== true
      )
        throw Error(`وضعیت هتل ${name} تغییر کرده است.`);
      for (const n of names) chosen.set(n, roomForHotel(detail, n)!.id);
      needed = new Set(chosen.values());
      hotel = detail;
      const attached = String(detail.attributes.roomTypeIds ?? '')
        .split(',')
        .filter(Boolean);
      if ([...needed].some((id) => !attached.includes(id))) {
        hotel = (
          await masterDataApi.update(
            'hotels',
            detail.id,
            {
              version: detail.version,
              values: { roomTypeIds: [...new Set([...attached, ...needed])] },
            },
            'defer',
          )
        ).data;
        input.onWrite?.();
      }
    }
    hotelMap.set(name, hotel);
    hotelRoomIds.set(name, chosen);
  }
  const packs = buildBulkPacks(
    plan,
    input.branchId,
    input.cityId,
    null,
    new Map([...hotelMap].map(([n, h]) => [n, h.id])),
    new Map([...roomMap].map(([n, r]) => [n, r.id])),
    hotelRoomIds,
  );
  onProgress('بررسی پکیج‌های موجود همین شهر برای به‌روزرسانی…');
  const directory = await loadPackDirectory(input.branchId, rateRequest);
  const columnImport = input.rows.every(
    (row) => row.sourceColumn !== undefined,
  );
  const periods = new Set(
    packs.map((p) =>
      JSON.stringify([p.checkIn, p.checkOut, columnImport ? null : p.currency]),
    ),
  );
  for (const p of closed)
    periods.add(JSON.stringify([p.checkIn, p.checkOut, null]));
  const existing: PackDetail[] = [];
  for (const summary of directory.filter(
    (p) =>
      !p.archivedAt &&
      p.cityId === input.cityId &&
      p.method === 'STAY' &&
      !p.tourDepartureId &&
      periods.has(
        JSON.stringify([
          p.checkIn,
          p.checkOut,
          columnImport ? null : p.currency,
        ]),
      ),
  )) {
    const detail = await rateRequest<PackDetail>(
      `/packs/${encodeURIComponent(summary.id)}`,
    );
    if (
      detail.id !== summary.id ||
      detail.branchId !== input.branchId ||
      detail.cityId !== input.cityId ||
      detail.checkIn !== summary.checkIn ||
      detail.checkOut !== summary.checkOut ||
      detail.currency !== summary.currency ||
      detail.method !== 'STAY' ||
      detail.tourDepartureId
    )
      throw Error('پکیج موجود حین بررسی تغییر کرد؛ دوباره تلاش کنید.');
    existing.push(detail);
  }
  const commands = planOccupancyReimport(packs, existing, columnImport);
  const archives = closed
    .map((p) =>
      matrixTarget(
        existing,
        { ...p, branchId: input.branchId, cityId: input.cityId },
        null,
      ),
    )
    .filter((p) => p !== undefined);
  const total = commands.length + archives.length;
  let saved = 0;
  let created = 0,
    updated = 0,
    archived = 0,
    unchanged = 0;
  try {
    for (const command of commands) {
      if (command.unchanged) {
        unchanged++;
        saved++;
        continue;
      }
      onProgress(
        `ثبت یا به‌روزرسانی پکیج ${saved + 1} از ${total}؛ ${saved} پکیج بررسی شده است…`,
      );
      await rateRequest(
        command.id ? `/packs/${encodeURIComponent(command.id)}` : '/packs',
        {
          ...formFeedback,
          method: command.id ? 'PATCH' : 'POST',
          body: JSON.stringify(command.body),
          headers: {
            'idempotency-key': await bulkOperationKey(
              command.id
                ? `${input.actorId}:update:${command.id}`
                : input.actorId,
              command.body,
            ),
          },
        },
      );
      input.onWrite?.();
      saved++;
      if (command.id) updated++;
      else created++;
    }
    for (const target of archives) {
      await rateRequest(`/packs/${encodeURIComponent(target.id)}/archive`, {
        ...formFeedback,
        method: 'POST',
        body: JSON.stringify({ expectedVersion: target.version }),
      });
      input.onWrite?.();
      saved++;
      archived++;
    }
  } catch (error) {
    throw Error(
      `${saved} از ${total} پکیج بررسی شده؛ ${created} جدید، ${updated} آپدیت، ${archived} بایگانی، ${unchanged} بدون تغییر. دوباره همین فایل را ثبت کنید. ${error instanceof Error ? error.message : 'ثبت ناموفق بود.'}`,
    );
  } finally {
    if (saved) input.onSaved();
  }
  return {
    packs: saved,
    prices: plan.priceCount,
    hotels: plan.hotelNames.size,
    created,
    updated,
    archived,
    unchanged,
  };
}
