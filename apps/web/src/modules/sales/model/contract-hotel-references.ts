import { defaultHotelMealLabel } from '@/modules/master-data/model/hotel-meal';
import type {
  MasterDataRecord,
  SalesContractOutputV1,
  SalesHotelStayInput,
} from '@nora/contracts';
import type { ContractPrintReferences } from './contract-print';

export function contractHotelReference(
  stay: SalesHotelStayInput,
  hotel?: MasterDataRecord,
  city?: MasterDataRecord,
) {
  const attributes = hotel?.attributes;
  const text = (value: unknown) =>
    typeof value === 'string' && value.trim() ? value.trim() : undefined;
  const cityName =
    text(city?.attributes?.englishName) ??
    text(city?.name) ??
    text(attributes?.cityName);
  const website = text(attributes?.website);
  const mealService = defaultHotelMealLabel(hotel);
  return {
    name: text(attributes?.englishName) ?? stay.hotelNameSnapshot,
    ...(cityName ? { city: cityName } : {}),
    ...(attributes?.starRating != null && attributes.starRating !== ''
      ? { grade: String(attributes.starRating) }
      : {}),
    ...(website ? { website } : {}),
    ...(mealService ? { mealService } : {}),
  };
}

export async function enrichContractHotels(
  output: SalesContractOutputV1,
  refs: ContractPrintReferences,
  read: (
    resource: 'hotels' | 'cities',
    id: string,
  ) => Promise<MasterDataRecord | undefined>,
) {
  const primary = output.contract.hotelSelection;
  if (!primary) return;
  refs.hotels ??= {};
  await Promise.all(
    [primary, ...(primary.additionalStays ?? [])].map(async (stay) => {
      const hotel = await read('hotels', stay.hotelId).catch(() => undefined);
      const attributes = hotel?.attributes ?? {};
      const cityId =
        typeof attributes.cityId === 'string' ? attributes.cityId : stay.cityId;
      const city = cityId
        ? await read('cities', cityId).catch(() => undefined)
        : undefined;
      if (city?.name && stay.cityId) refs.names[stay.cityId] = city.name;
      refs.hotels![stay.hotelId] = contractHotelReference(stay, hotel, city);
    }),
  );
}
