'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useDisplayLanguage } from '@/i18n/locale-context';

import { packagePricingApi } from '../api/client';
import { getPublicApiBaseUrl } from '@/lib/environment';
import { readTicketAirlineMarks } from '@/modules/ticket-catalog/public/airline-marks';
import { Skeleton } from '@/components/ui/surfaces';
import {
  sortPosterHotels,
  type PackageGeneratorData,
} from '../model/package-generator-data';
import type { ExcelPackageGeneratorData } from '../model/excel-package-generator-data';
import { GeneratorDailyPackagePublisher } from './generator-daily-package-publisher';

export const sourcePackageGeneratorPath =
  '/package-generator/index.html?v=rubi-langkawi-1216';

async function transparentPosterLogo(source: string | undefined) {
  if (!source) return source;
  const image = new Image();
  image.src = source;
  await image.decode();
  const canvas = document.createElement('canvas');
  const scale = Math.min(
    1,
    512 / Math.max(image.naturalWidth, image.naturalHeight),
  );
  canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
  const context = canvas.getContext('2d');
  if (!context) return source;
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
  for (let i = 0; i < pixels.data.length; i += 4) {
    if (
      Math.min(pixels.data[i]!, pixels.data[i + 1]!, pixels.data[i + 2]!) >= 247
    )
      pixels.data[i + 3] = 0;
  }
  context.putImageData(pixels, 0, 0);
  return canvas.toDataURL('image/png');
}

export function SourcePackageGenerator({
  importData,
}: { importData?: PackageGeneratorData | ExcelPackageGeneratorData } = {}) {
  const [loaded, setLoaded] = useState(false);
  const language = useDisplayLanguage();
  const frame = useRef<HTMLIFrameElement>(null);
  const airline = importData?.airline;
  const sourceId = importData?.sourceId;
  const hotelIds = useMemo(
    () =>
      [
        ...new Set(
          importData?.groups.flatMap((group) =>
            group.hotels.flatMap((hotel) =>
              'hotelId' in hotel && typeof hotel.hotelId === 'string'
                ? [hotel.hotelId]
                : [],
            ),
          ),
        ),
      ]
        .sort()
        .join(','),
    [importData],
  );
  const [posterReferences, setPosterReferences] = useState<{
    sourceId: string;
    airline: string | undefined;
    logo: string | undefined;
    rates: Record<string, string>;
    hotelIds: string;
    ratings: Record<string, number>;
  }>();
  useEffect(() => {
    if (!sourceId) return;
    let active = true;
    const base = getPublicApiBaseUrl();
    const session = packagePricingApi.session();
    const logo =
      airline && base
        ? session
            .then(() =>
              readTicketAirlineMarks([airline], (path) =>
                fetch(
                  base +
                    path.replace(
                      '/master-data/',
                      '/master-data/selections/sales/',
                    ),
                  {
                    credentials: 'include',
                    cache: 'no-store',
                    signal: AbortSignal.timeout(15_000),
                  },
                ),
              ),
            )
            .then((marks) => {
              const source = marks[airline]?.logoDataUrl;
              return /ایر\s*تور|air\s*tour/i.test(airline)
                ? transparentPosterLogo(source).catch(() => source)
                : source;
            })
            .catch(() => undefined)
        : Promise.resolve(undefined);
    const rates = session
      .then(packagePricingApi.tourBuyRates)
      .catch(() => ({}));
    const ratings = session
      .then(async () =>
        Object.fromEntries(
          await Promise.all(
            base && hotelIds
              ? hotelIds.split(',').map(async (id) => {
                  try {
                    const response = await fetch(
                      `${base}/master-data/selections/sales/hotels/${encodeURIComponent(id)}`,
                      {
                        credentials: 'include',
                        cache: 'no-store',
                        signal: AbortSignal.timeout(8_000),
                      },
                    );
                    const rating = response.ok
                      ? Number(
                          (await response.json()).data?.attributes?.starRating,
                        )
                      : undefined;
                    return Number.isInteger(rating) &&
                      rating >= 1 &&
                      rating <= 5
                      ? [[id, rating] as const]
                      : [];
                  } catch {
                    return [];
                  }
                })
              : [],
          ).then((items) => items.flat()),
        ),
      )
      .catch(() => ({}) as Record<string, number>);
    void Promise.all([logo, rates, ratings]).then(([logo, rates, ratings]) => {
      if (active)
        setPosterReferences({
          sourceId,
          airline,
          logo,
          rates,
          hotelIds,
          ratings,
        });
    });
    return () => {
      active = false;
    };
  }, [airline, sourceId, hotelIds]);
  useEffect(() => {
    const send = () => {
      if (
        importData &&
        posterReferences &&
        posterReferences.sourceId === sourceId &&
        posterReferences.airline === airline &&
        posterReferences.hotelIds === hotelIds
      )
        frame.current?.contentWindow?.postMessage(
          {
            type: 'rubi-package-pricing',
            data: {
              ...importData,
              groups: sortPosterHotels<(typeof importData.groups)[number]>(
                importData.groups,
                posterReferences.rates,
              ).map((group) => ({
                ...group,
                hotels: group.hotels.map((hotel) => {
                  const rating =
                    'hotelId' in hotel && typeof hotel.hotelId === 'string'
                      ? posterReferences.ratings[hotel.hotelId]
                      : undefined;
                  return rating ? { ...hotel, stars: `${rating}*` } : hotel;
                }),
              })),
              airlineLogo: posterReferences.logo,
            },
          },
          window.location.origin,
        );
    };
    const ready = (event: MessageEvent) => {
      if (
        event.origin === window.location.origin &&
        event.source === frame.current?.contentWindow &&
        event.data?.type === 'rubi-package-pricing-ready'
      )
        send();
    };
    window.addEventListener('message', ready);
    if (loaded) send();
    return () => window.removeEventListener('message', ready);
  }, [importData, loaded, airline, sourceId, hotelIds, posterReferences]);
  useEffect(() => {
    if (loaded)
      frame.current?.contentWindow?.postMessage(
        { type: 'rubi-display-language', language },
        window.location.origin,
      );
  }, [language, loaded]);

  return (
    <>
      <GeneratorDailyPackagePublisher frame={frame} loaded={loaded} />
      <section
        aria-label="پکیج‌ساز کامل"
        className="relative lg:min-h-[52rem] overflow-hidden rounded-2xl border border-primary/20 bg-gradient-to-br from-primary/5 via-[#edf3fa] to-amber-50/70 shadow-xl shadow-primary/10"
      >
        {!loaded ? (
          <div className="absolute inset-0 z-10 grid gap-4 bg-background p-5">
            <Skeleton className="h-16" />
            <div className="grid gap-4 lg:grid-cols-[20rem_minmax(0,1fr)]">
              <Skeleton className="h-[44rem]" />
              <Skeleton className="h-[44rem]" />
            </div>
          </div>
        ) : null}
        <iframe
          ref={frame}
          data-package-generator=""
          className="block h-[calc(100vh-7rem)] lg:min-h-[52rem] w-full border-0"
          onLoad={() => setLoaded(true)}
          referrerPolicy="no-referrer"
          src={sourcePackageGeneratorPath}
          title="پکیج‌ساز کامل سفر"
        />
      </section>
    </>
  );
}
