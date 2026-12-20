'use client';
import { useEffect, useRef, useState } from 'react';
import {
  increaseStandaloneHotelSaleAmount,
  standaloneHotelSaleAmount,
} from '@nora/contracts';
import type {
  LoginResponse,
  StandaloneHotelSaleV1,
  HotelRegisteredPeriodV1,
} from '@nora/contracts';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/form-controls';
import { Card, PageHeader } from '@/components/ui/surfaces';
import { currencySymbol } from '@/lib/currency-symbol';
import Link from '@/components/access-link';
import { packagePricingApi } from '../api/client';
import { HotelRegisteredPeriods } from './hotel-registered-periods';

export function StandaloneHotelSalesWorkspace() {
  const [session, setSession] = useState<LoginResponse | null>(null);
  const [selected, setSelected] = useState<HotelRegisteredPeriodV1 | null>(
    null,
  );
  const [detail, setDetail] = useState<StandaloneHotelSaleV1 | null>(null);
  const [prices, setPrices] = useState<Record<string, string>>({});
  const [increase, setIncrease] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const request = useRef(0);
  useEffect(() => {
    void packagePricingApi
      .session()
      .then(setSession)
      .catch((cause) => setError(String(cause.message)));
  }, []);
  const load = async (row: HotelRegisteredPeriodV1) => {
    if (!session) return;
    const token = ++request.current;
    setSelected(row);
    setDetail(null);
    setPrices({});
    setError('');
    setBusy(true);
    try {
      const data = await packagePricingApi.hotelSale(row.hotelRateId, session);
      if (token !== request.current) return;
      setDetail(data);
      setPrices(
        Object.fromEntries(
          data.rates.map((rate) => [rate.key, rate.saleAmount]),
        ),
      );
    } catch (cause) {
      if (token === request.current)
        setError(
          cause instanceof Error ? cause.message : 'دریافت قیمت ناموفق بود.',
        );
    } finally {
      if (token === request.current) setBusy(false);
    }
  };
  const canPublish = session?.user.permissions.includes(
    'package_pricing.publish',
  );
  const publish = async () => {
    if (!session || !detail) return;
    const token = ++request.current;
    setBusy(true);
    setError('');
    try {
      const data = await packagePricingApi.publishHotelSale(
        detail.hotelRateId,
        {
          expectedRevision: detail.revision,
          prices: detail.rates.map((rate) => ({
            key: rate.key,
            saleAmount: prices[rate.key]!,
          })),
        },
        session,
      );
      if (token === request.current) {
        setDetail(data);
        setPrices(
          Object.fromEntries(
            data.rates.map((rate) => [rate.key, rate.saleAmount]),
          ),
        );
      }
    } catch (cause) {
      if (token === request.current)
        setError(
          cause instanceof Error ? cause.message : 'انتشار قیمت ناموفق بود.',
        );
    } finally {
      if (token === request.current) setBusy(false);
    }
  };
  const markup = () => {
    if (!detail) return;
    const next = detail.rates.map(
      ({ key, tariff }) =>
        [
          key,
          increaseStandaloneHotelSaleAmount(
            tariff.amount,
            increase,
            tariff.currencyCode,
          ),
        ] as const,
    );
    if (next.some(([, amount]) => amount === null)) {
      setError('قیمت فروش نامعتبر است.');
      return;
    }
    setError('');
    setPrices(Object.fromEntries(next.map(([key, amount]) => [key, amount!])));
  };
  return (
    <div className="space-y-4">
      <PageHeader title="فروش هتل" />
      <Button asChild variant="outline">
        <Link href="/sales/pricing">بازگشت به مدیریت پکیج</Link>
      </Button>
      {error && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}
      {session && (
        <Card className="p-4">
          <HotelRegisteredPeriods
            session={session}
            onSelect={(row) => void load(row)}
          />
        </Card>
      )}
      {selected && (
        <Card className="space-y-4 p-4">
          <h2 className="font-bold">
            {selected.hotelName} · {selected.checkIn} – {selected.checkOut}
          </h2>
          {busy && <p role="status">در حال دریافت اطلاعات…</p>}
          {detail && (
            <>
              <p className="text-sm">
                {detail.revision
                  ? `نسخه منتشرشده ${detail.revision}`
                  : 'منتشر نشده'}
              </p>
              {!detail.rates.length ? (
                <p>نرخ تفکیکی اتاق برای این بازه ثبت نشده است.</p>
              ) : (
                <>
                  <div className="flex flex-wrap items-end gap-2">
                    <label className="grid gap-1 text-sm">
                      افزایش درصدی قیمت خرید
                      <Input
                        value={increase}
                        onChange={(event) => setIncrease(event.target.value)}
                        inputMode="decimal"
                      />
                    </label>
                    <Button
                      variant="outline"
                      onClick={markup}
                      disabled={busy || !canPublish}
                    >
                      اعمال افزایش
                    </Button>
                  </div>
                  <div className="overflow-auto rounded-lg border">
                    <table className="w-full text-start text-sm">
                      <thead className="bg-muted">
                        <tr>
                          {[
                            'نوع اتاق',
                            'ترکیب اتاق',
                            'سرویس',
                            'بازه',
                            'مبنای نرخ',
                            'قیمت خرید',
                            'قیمت فروش',
                          ].map((title) => (
                            <th key={title} className="p-3 text-start">
                              {title}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {detail.rates.map(({ key, roomTypeName, tariff }) => (
                          <tr key={key} className="border-t">
                            <td className="p-3">{roomTypeName}</td>
                            <td className="p-3">
                              {tariff.composition} · {tariff.adults} بزرگسال{' '}
                              {tariff.childAges
                                .map((age) => `${age.min}–${age.maxExclusive}`)
                                .join(' / ')}
                            </td>
                            <td className="p-3">{tariff.board}</td>
                            <td className="p-3 whitespace-nowrap" dir="ltr">
                              {tariff.startsOn} – {tariff.endsOnExclusive}
                            </td>
                            <td className="p-3">
                              {tariff.amountBasis === 'PERSON_STAY'
                                ? 'هر نفر / اقامت'
                                : tariff.amountBasis === 'PERSON_NIGHT'
                                  ? 'هر نفر / شب'
                                  : 'اتاق / شب'}
                            </td>
                            <td className="p-3 whitespace-nowrap">
                              {tariff.amount}{' '}
                              {currencySymbol(tariff.currencyCode)}
                            </td>
                            <td className="p-3">
                              <Input
                                className="min-w-28"
                                aria-label={`${roomTypeName} ${tariff.composition} قیمت فروش`}
                                inputMode="decimal"
                                value={prices[key] ?? ''}
                                disabled={busy || !canPublish}
                                onChange={(event) =>
                                  setPrices((old) => ({
                                    ...old,
                                    [key]: event.target.value,
                                  }))
                                }
                              />
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <Button
                    disabled={
                      busy ||
                      !canPublish ||
                      detail.rates.some(
                        ({ key, tariff }) =>
                          standaloneHotelSaleAmount(
                            prices[key] ?? '',
                            tariff.currencyCode,
                          ) === null,
                      )
                    }
                    onClick={() => void publish()}
                  >
                    انتشار قیمت فروش هتل
                  </Button>
                </>
              )}
            </>
          )}
        </Card>
      )}
    </div>
  );
}
