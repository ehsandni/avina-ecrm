'use client';

import { useEffect, useState } from 'react';
import { SearchCombobox } from '@/components/ui/search-combobox';
import { rateRequest } from './controls';
import {
  loadPackDestinations,
  type DestinationChoice,
} from './pack-destinations';

type CombinedHotelChoice = DestinationChoice & {
  roomTypes?: { id: string; name: string }[];
};

async function loadCombinedRateHotels(cityId: string) {
  const hotels: CombinedHotelChoice[] = [];
  if (!cityId) return hotels;
  for (let page = 1; page <= 50; page++) {
    const query = new URLSearchParams({
      kind: 'hotels',
      cityId,
      page: String(page),
    });
    const response = await rateRequest<{
      data: CombinedHotelChoice[];
      meta: { total: number };
    }>('/pack-options?' + query);
    hotels.push(...response.data);
    if (hotels.length === response.meta.total) return hotels;
    if (!response.data.length || hotels.length > response.meta.total) break;
  }
  throw Error('فهرست هتل‌های شهر کامل دریافت نشد.');
}

export function useCombinedRateHotels(routeKey: string) {
  const [results, setResults] = useState<{
    routeKey: string;
    hotels: CombinedHotelChoice[][];
    error: string;
  }>();
  useEffect(() => {
    let active = true;
    void Promise.all(routeKey.split(':').map(loadCombinedRateHotels)).then(
      (hotels) => {
        if (active) setResults({ routeKey, hotels, error: '' });
      },
      (reason: unknown) => {
        if (active)
          setResults({
            routeKey,
            hotels: [],
            error:
              reason instanceof Error
                ? reason.message
                : 'فهرست هتل‌های شهر کامل دریافت نشد.',
          });
      },
    );
    return () => {
      active = false;
    };
  }, [routeKey]);
  return results?.routeKey === routeKey
    ? { ...results, loading: false }
    : { hotels: [], error: '', loading: true };
}

export function CombinedRateDestination({
  name,
  countries,
  value,
  disabled,
  onChange,
}: {
  name: string;
  countries: readonly DestinationChoice[];
  value: { countryId: string; cityId: string };
  disabled: boolean;
  onChange: (selection: { countryId: string; cityId: string }) => void;
}) {
  const { countryId, cityId } = value;
  const [result, setResult] = useState<{
    countryId: string;
    cities: DestinationChoice[];
    error: string;
  }>();
  useEffect(() => {
    if (!countryId) return;
    let active = true;
    void loadPackDestinations('cities', rateRequest, countryId)
      .then((cities) => {
        if (active) setResult({ countryId, cities, error: '' });
      })
      .catch((reason: unknown) => {
        if (active)
          setResult({
            countryId,
            cities: [],
            error:
              reason instanceof Error
                ? reason.message
                : 'دریافت اطلاعات ناموفق بود.',
          });
      });
    return () => {
      active = false;
    };
  }, [countryId]);
  const cities = result?.countryId === countryId ? result.cities : [];
  return (
    <fieldset className="grid gap-3 rounded-xl border p-3" disabled={disabled}>
      <legend className="px-1 text-sm font-bold">{name}</legend>
      <SearchCombobox
        label={name + ' · کشور'}
        placeholder="انتخاب کشور"
        value={countryId}
        disabled={disabled}
        options={countries.map((country) => ({
          value: country.id,
          label: country.name,
        }))}
        onValueChange={(id) => onChange({ countryId: id, cityId: '' })}
      />
      <SearchCombobox
        label={name + ' · شهر'}
        placeholder="انتخاب شهر"
        value={cityId}
        disabled={disabled || result?.countryId !== countryId}
        options={cities.map((city) => ({ value: city.id, label: city.name }))}
        onValueChange={(id) => onChange({ countryId, cityId: id })}
      />
      {result?.countryId === countryId && result.error && (
        <p role="alert">{result.error}</p>
      )}
    </fieldset>
  );
}
