'use client';
import { currencySymbol } from '@/lib/currency-symbol';
import { useEffect, useState } from 'react';
import type { SalesContractProfitV1 } from '@nora/contracts';
import { salesApi } from '@/modules/sales/api/client';
import { Button } from '@/components/ui/button';
import { formatSalesMoney } from '@/components/ui/money-input';
import {
  Calculator,
  CheckCircle2,
  Clock3,
  TrendingDown,
  TrendingUp,
  Minus,
} from 'lucide-react';
import styles from './contract-profit.module.css';

type ProfitRow = SalesContractProfitV1['totals'][number];

function ProfitTile({
  initial = false,
  profit,
  purchase,
  margin,
}: {
  initial?: boolean;
  profit: string | null;
  purchase: string | null;
  margin: string | null;
}) {
  const Icon = initial ? Calculator : profit === null ? Clock3 : CheckCircle2;
  return (
    <div
      className={styles.tile}
      data-stage={initial ? 'initial' : 'actual'}
      data-loss={profit?.startsWith('-')}
    >
      <div className={styles.tileHeading}>
        <h5>
          <Icon size={17} aria-hidden />
          {initial ? 'سود اولیه' : 'سود ثانویه (واقعی)'}
        </h5>
        {margin !== null && (
          <bdi
            dir="ltr"
            className={styles.margin}
            title="درصد سود از فروش خالص"
          >
            {formatSalesMoney(margin)}٪
          </bdi>
        )}
      </div>
      {profit === null ? (
        <span className={styles.pending}>
          {initial ? 'هزینهٔ اولیه در دسترس نیست' : 'در انتظار تکمیل هزینه‌ها'}
        </span>
      ) : (
        <bdi dir="ltr" className={styles.profit}>
          {formatSalesMoney(profit)}
        </bdi>
      )}
      <div className={styles.purchase}>
        <span>{initial ? 'خرید برآوردی زمان قرارداد' : 'خرید ثبت‌شده'}</span>
        <bdi dir="ltr">
          {purchase === null ? '—' : formatSalesMoney(purchase)}
        </bdi>
      </div>
    </div>
  );
}

function CurrencyComparison({ row }: { row: ProfitRow }) {
  const comparison = row.comparison;
  const difference = comparison?.profitDifference ?? null;
  const direction =
    difference === null || difference === '0'
      ? 'flat'
      : difference.startsWith('-')
        ? 'down'
        : 'up';
  const Trend =
    direction === 'flat'
      ? Minus
      : direction === 'up'
        ? TrendingUp
        : TrendingDown;
  return (
    <section
      className={styles.currency}
      aria-label={'سود قرارداد به ' + row.currencyCode}
    >
      <div className={styles.currencyHeading}>
        <h4>
          <span>{currencySymbol(row.currencyCode)}</span>
          <bdi dir="ltr">{row.currencyCode}</bdi>
        </h4>
        <div>
          فروش خالص <bdi dir="ltr">{formatSalesMoney(row.salesAmount)}</bdi>
        </div>
      </div>
      <div className={styles.pair}>
        <ProfitTile
          initial
          profit={comparison?.initialProfitAmount ?? null}
          purchase={comparison?.initialPurchaseAmount ?? null}
          margin={comparison?.initialMarginPercent ?? null}
        />
        <ProfitTile
          profit={row.profitAmount}
          purchase={row.purchaseAmount}
          margin={comparison?.actualMarginPercent ?? null}
        />
      </div>
      {difference !== null && (
        <div className={styles.difference} data-direction={direction}>
          <Trend size={17} aria-hidden />
          {direction === 'flat'
            ? 'سود نسبت به برآورد اولیه تغییری نکرده است'
            : direction === 'up'
              ? 'افزایش سود نسبت به برآورد اولیه'
              : 'کاهش سود نسبت به برآورد اولیه'}
          <bdi dir="ltr">
            {direction === 'up' ? '+' : ''}
            {formatSalesMoney(difference)}
          </bdi>
        </div>
      )}
    </section>
  );
}

export function ContractProfitDetails({
  value,
}: {
  value: SalesContractProfitV1;
}) {
  return (
    <div className={styles.details} dir="rtl">
      <p className={styles.explanation}>
        سود از کسر هزینهٔ خرید از فروش خالص به دست می‌آید. درصد سود برای هر ارز
        جداگانه و فقط با فروش مثبت محاسبه می‌شود.
      </p>
      {!value.complete && (
        <div role="status" className={styles.warning}>
          <p>برای محاسبهٔ سود واقعی، هزینهٔ این خدمات هنوز ثبت نشده است</p>
          <ul>
            {value.missingServiceTitles.map((title, index) => (
              <li key={index}>{title}</li>
            ))}
          </ul>
        </div>
      )}
      {value.totals.length ? (
        value.totals.map((row) => (
          <CurrencyComparison row={row} key={row.currencyCode} />
        ))
      ) : (
        <p role="status">هنوز مبلغی برای این قرارداد ثبت نشده است.</p>
      )}
      {value.costs.length > 0 && (
        <section className={styles.costs}>
          <h3>خرید ثبت‌شده</h3>
          <ul>
            {value.costs.map((cost, index) => (
              <li key={cost.referenceId + ':' + index}>
                <div className={styles.costDescription}>
                  <span>{cost.serviceTitles.join('، ')}</span>
                  <small>
                    {cost.source === 'FINANCE_TICKET'
                      ? 'خرید بلیت ثبت‌شده در مالی'
                      : cost.source === 'INSURANCE'
                        ? 'بیمه‌نامه صادرشده'
                        : 'خرید رزرواسیون'}
                  </small>
                </div>
                <span className={styles.costAmount}>
                  <bdi dir="ltr">{formatSalesMoney(cost.amount)}</bdi>
                  <span>{currencySymbol(cost.currencyCode)}</span>
                  <bdi dir="ltr" className={styles.currencyCode}>
                    {cost.currencyCode}
                  </bdi>
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

export function ContractProfit({ id }: { id: string }) {
  return <ProfitRequest key={id} id={id} />;
}

function ProfitRequest({ id }: { id: string }) {
  const [value, setValue] = useState<SalesContractProfitV1 | null>(null);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let live = true;
    salesApi
      .profit(id)
      .then(({ data }) => {
        if (live) setValue(data);
      })
      .catch((reason: unknown) => {
        if (live)
          setError(
            reason instanceof Error ? reason.message : 'دریافت سود ناموفق بود.',
          );
      });
    return () => {
      live = false;
    };
  }, [id, retry]);
  return (
    <section className={styles.panel} dir="rtl">
      <h3 className="text-base font-bold">هزینه خرید و سود قرارداد</h3>
      {
        <>
          {error ? (
            <p role="alert">
              {error}{' '}
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setValue(null);
                  setError('');
                  setRetry((v) => v + 1);
                }}
              >
                تلاش دوباره
              </Button>
            </p>
          ) : !value ? (
            <p role="status">در حال دریافت هزینه‌ها…</p>
          ) : (
            <ContractProfitDetails value={value} />
          )}
        </>
      }
    </section>
  );
}
