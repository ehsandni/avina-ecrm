import type { MasterDataRecord, MasterDataResource } from '@nora/contracts';
import { masterDataApi } from '@/modules/master-data/api/client';
import { rateRequest } from './controls';
import {
  buildBulkPacks,
  bulkOperationKey,
  exactReference,
  matchingImportReferences,
  planOccupancyBatch,
} from './occupancy-bulk';
import type { ImportedOccupancy } from './occupancy-import';
import { loadPackDirectory } from './existing-packs-model';
import { planOccupancyReimport } from './occupancy-reimport';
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

export type RoomImportChoice = {
  key: string;
  hotel: string;
  room: string;
  options: { id: string; label: string }[];
};

export class RoomImportChoiceRequired extends Error {
  constructor(public readonly choices: RoomImportChoice[]) {
    super('نوع اتاق‌های مبهم را مشخص کنید؛ هنوز بسته‌ای ثبت نشده است.');
  }
}

const roomKey = (hotel: string, room: string) => JSON.stringify([hotel, room]);
const hotelRoomIds = (hotel?: MasterDataRecord) =>
  String(hotel?.attributes.roomTypeIds ?? '')
    .split(',')
    .filter(Boolean);

export async function registerOccupancyBatch(input: {
  rows: readonly ImportedOccupancy[];
  branchId: string;
  cityId: string;
  countryId: string;
  actorId: string;
  permissions: readonly string[];
  roomSelections?: Readonly<Record<string, string>>;
  onProgress: (message: string) => void;
  onSaved: () => void;
}) {
  const { onProgress } = input;
  const plan = planOccupancyBatch(input.rows);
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
    if (existing) hotelMap.set(name, existing);
  }
  const resolvedRooms = new Map<string, MasterDataRecord>();
  const missingRooms = new Set<string>();
  const choices: RoomImportChoice[] = [];
  const roomsByHotel = new Map(
    [...plan.hotelNames].map((hotel) => [
      hotel,
      new Set(
        plan.groups.flatMap((group) => [
          ...(group.hotels.get(hotel)?.keys() ?? []),
        ]),
      ),
    ]),
  );
  for (const [hotel, names] of roomsByHotel) {
    const linked = hotelRoomIds(hotelMap.get(hotel));
    for (const room of names) {
      const key = roomKey(hotel, room);
      const matches = matchingImportReferences(roomTypes, room);
      const active = matches.filter((record) => record.status === 'active');
      if (!matches.length) {
        missingRooms.add(room);
        continue;
      }
      if (!active.length)
        throw Error(`«${room}» غیرفعال است؛ خودکار فعال نمی‌شود.`);
      const linkedMatches = active.filter((record) =>
        linked.includes(record.id),
      );
      const candidates = linkedMatches.length ? linkedMatches : active;
      const selected = candidates.find(
        (candidate) => candidate.id === input.roomSelections?.[key],
      );
      if (selected || candidates.length === 1) {
        resolvedRooms.set(key, selected ?? candidates[0]!);
        continue;
      }
      choices.push({
        key,
        hotel,
        room,
        options: candidates.map((candidate) => ({
          id: candidate.id,
          label: `${candidate.name} · ${candidate.code}`,
        })),
      });
    }
  }
  if (choices.length) throw new RoomImportChoiceRequired(choices);
  const resolveRoom = (hotel: string, room: string) =>
    resolvedRooms.get(roomKey(hotel, room)) ?? roomMap.get(room);
  const needsCreate =
    hotelMap.size !== plan.hotelNames.size || missingRooms.size > 0;
  if (needsCreate && !input.permissions.includes('master_data.create'))
    throw Error('برای ساخت موارد جدید، دسترسی ایجاد اطلاعات پایه لازم است.');
  const linksNeeded = [...roomsByHotel].some(([name, rooms]) => {
    const hotel = hotelMap.get(name);
    const ids = hotelRoomIds(hotel);
    return (
      hotel &&
      [...rooms].some(
        (room) => !ids.includes(resolveRoom(name, room)?.id ?? ''),
      )
    );
  });
  if (linksNeeded && !input.permissions.includes('master_data.update'))
    throw Error(
      'برای اتصال اتاق جدید به هتل موجود، دسترسی ویرایش اطلاعات پایه لازم است.',
    );
  // No deletion/rollback: accepted references and packs survive a partial failure.
  for (const [name, capacity] of plan.capacities) {
    if (missingRooms.has(name)) {
      onProgress(`ایجاد نوع اتاق: ${name}`);
      roomMap.set(
        name,
        (
          await masterDataApi.create('room-types', {
            values: { name, referenceCapacity: capacity },
          })
        ).data,
      );
    }
  }
  for (const name of plan.hotelNames) {
    const needed = new Set(
      [...roomsByHotel.get(name)!].map((room) => resolveRoom(name, room)!.id),
    );
    let hotel = hotelMap.get(name);
    if (!hotel) {
      onProgress(`ایجاد هتل در شهر انتخاب‌شده: ${name}`);
      hotel = (
        await masterDataApi.create('hotels', {
          values: {
            name,
            cityId: input.cityId,
            isSaleableReference: 'true',
            roomTypeIds: [...needed],
          },
        })
      ).data;
    } else {
      const detail = (await masterDataApi.detail('hotels', hotel.id)).data;
      if (
        detail.status !== 'active' ||
        detail.attributes.cityId !== input.cityId ||
        detail.attributes.isSaleableReference !== true
      )
        throw Error(`وضعیت هتل ${name} تغییر کرده است.`);
      const attached = String(detail.attributes.roomTypeIds ?? '')
        .split(',')
        .filter(Boolean);
      if ([...needed].some((id) => !attached.includes(id))) {
        hotel = (
          await masterDataApi.update('hotels', detail.id, {
            version: detail.version,
            values: { roomTypeIds: [...new Set([...attached, ...needed])] },
          })
        ).data;
      }
    }
    hotelMap.set(name, hotel);
  }
  const packs = buildBulkPacks(
    plan,
    input.branchId,
    input.cityId,
    null,
    new Map([...hotelMap].map(([n, h]) => [n, h.id])),
    new Map([...roomMap].map(([n, r]) => [n, r.id])),
    (hotel, room) => resolveRoom(hotel, room)?.id,
  );
  onProgress('بررسی بسته‌های موجود همین شهر برای به‌روزرسانی…');
  const directory = await loadPackDirectory(input.branchId, rateRequest);
  const periods = new Set(
    packs.map((p) => JSON.stringify([p.checkIn, p.checkOut, p.currency])),
  );
  const existing: PackDetail[] = [];
  for (const summary of directory.filter(
    (p) =>
      p.cityId === input.cityId &&
      p.method === 'STAY' &&
      !p.tourDepartureId &&
      periods.has(JSON.stringify([p.checkIn, p.checkOut, p.currency])),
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
      throw Error('بسته موجود حین بررسی تغییر کرد؛ دوباره تلاش کنید.');
    existing.push(detail);
  }
  const commands = planOccupancyReimport(packs, existing);
  let saved = 0;
  let created = 0,
    updated = 0,
    unchanged = 0;
  try {
    for (const command of commands) {
      if (command.unchanged) {
        unchanged++;
        saved++;
        continue;
      }
      onProgress(
        `ثبت یا به‌روزرسانی بسته ${saved + 1} از ${commands.length}؛ ${saved} بسته بررسی شده است…`,
      );
      await rateRequest(
        command.id ? `/packs/${encodeURIComponent(command.id)}` : '/packs',
        {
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
      saved++;
      if (command.id) updated++;
      else created++;
    }
  } catch (error) {
    throw Error(
      `${saved} از ${commands.length} بسته بررسی شده؛ ${created} جدید، ${updated} آپدیت، ${unchanged} بدون تغییر. دوباره همین فایل را ثبت کنید. ${error instanceof Error ? error.message : 'ثبت ناموفق بود.'}`,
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
    unchanged,
  };
}
