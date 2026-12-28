'use client';

import { antalyaArea } from '../model/antalya-generator-data';
import { packageExportFeedback } from './package-export-feedback';
import { showToast } from '@/components/ui/toast';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useDisplayLanguage } from '@/i18n/locale-context';

import { packagePricingApi } from '../api/client';
import { getPublicApiBaseUrl } from '@/lib/environment';
import { readTicketAirlineMarks } from '@/modules/ticket-catalog/public/airline-marks';
import { Skeleton } from '@/components/ui/surfaces';
import {
  bannerRows,
  type PackageGeneratorData,
} from '../model/package-generator-data';
import type { ExcelPackageGeneratorData } from '../model/excel-package-generator-data';
import { GeneratorDailyPackagePublisher } from './generator-daily-package-publisher';

export const sourcePackageGeneratorPath =
  '/package-generator/index.html?v=excel-details-1228';

export function SourcePackageGenerator({
  importData,
}: { importData?: PackageGeneratorData | ExcelPackageGeneratorData } = {}) {
  const [loaded, setLoaded] = useState(false);
  const language = useDisplayLanguage();
  const frame = useRef<HTMLIFrameElement>(null);
  useEffect(() => {
    const onExport = (event: MessageEvent<unknown>) => {
      const result = packageExportFeedback(
        event,
        frame.current?.contentWindow,
        window.location.origin,
      );
      if (result) showToast(result);
    };
    window.addEventListener('message', onExport);
    return () => window.removeEventListener('message', onExport);
  }, []);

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
    ratings: Record<string, { rating?: number; area: string }>;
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
            .then((marks) => marks[airline]?.logoDataUrl)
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
                    if (!response.ok) return [];
                    const hotel = (await response.json()).data;
                    const rating = Number(hotel?.attributes?.starRating);
                    return [
                      [
                        id,
                        {
                          ...(Number.isInteger(rating) &&
                          rating >= 1 &&
                          rating <= 5
                            ? { rating }
                            : {}),
                          area: antalyaArea({
                            sourceDestination:
                              hotel?.attributes?.sourceDestination,
                            hotelAddress: hotel?.attributes?.address,
                            hotelName: hotel?.name ?? '',
                          }),
                        },
                      ] as const,
                    ];
                  } catch {
                    return [];
                  }
                })
              : [],
          ).then((items) => items.flat()),
        ),
      )
      .catch(() => ({}) as Record<string, { rating?: number; area: string }>);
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
              groups: bannerRows<(typeof importData.groups)[number]>(
                importData.groups,
                posterReferences.rates,
              ).map((group) => {
                // Purchase amounts only determine order in the ERP; the frame receives sale data.
                const publicGroup = { ...group };
                if ('bannerHotelKey' in publicGroup)
                  Reflect.deleteProperty(publicGroup, 'bannerHotelKey');
                if ('purchaseDoubleParts' in publicGroup)
                  delete publicGroup.purchaseDoubleParts;
                return {
                  ...publicGroup,
                  hotels: group.hotels.map((hotel) => {
                    const reference =
                      'hotelId' in hotel && typeof hotel.hotelId === 'string'
                        ? posterReferences.ratings[hotel.hotelId]
                        : undefined;
                    return {
                      ...hotel,
                      ...(reference?.rating
                        ? { stars: `${reference.rating}*` }
                        : {}),
                      ...(importData.template === 'antalya-niyayesh' &&
                      reference?.area
                        ? { city: reference.area }
                        : {}),
                    };
                  }),
                };
              }),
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
