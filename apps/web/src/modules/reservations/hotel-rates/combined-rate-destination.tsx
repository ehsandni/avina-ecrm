'use client';

import { useEffect, useState } from 'react';
import { SearchCombobox } from '@/components/ui/search-combobox';
import { rateRequest } from './controls';
import {
  loadPackDestinations,
  type DestinationChoice,
} from './pack-destinations';

export function useCombinedRateHotels(cityId: string) {
  const [result, setResult] = useState<{
    cityId: string;
    hotels: DestinationChoice[];
    error: string;
  }>();
  useEffect(() => {
    if (!cityId) return;
    let active = true;
    async function load() {
      const hotels: DestinationChoice[] = [];
      for (let page = 1; page <= 50; page++) {
        const query = new URLSearchParams({
          kind: 'hotels',
          cityId,
          page: String(page),
        });
        const response = await rateRequest<{
          data: DestinationChoice[];
          meta: { total: number };
        }>('/pack-options?' + query);
        if (!active) return;
        hotels.push(...response.data);
        if (hotels.length === response.meta.total) {
          setResult({ cityId, hotels, error: '' });
          return;
        }
        if (!response.data.length || hotels.length > response.meta.total) break;
      }
      throw Error('فهرست هتل‌های شهر کامل دریافت نشد.');
    }
    void load().catch((reason: unknown) => {
      if (active)
        setResult({
          cityId,
          hotels: [],
          error:
            reason instanceof Error
              ? reason.message
              : 'فهرست هتل‌های شهر کامل دریافت نشد.',
        });
    });
    return () => {
      active = false;
    };
  }, [cityId]);
  return {
    hotels: result?.cityId === cityId ? result.hotels : [],
    error: result?.cityId === cityId ? result.error : '',
    loading: !!cityId && result?.cityId !== cityId,
  };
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
