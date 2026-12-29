'use client';
import { useEffect, useState } from 'react';
import { Download, FileSpreadsheet } from 'lucide-react';
import { getPublicApiBaseUrl } from '@/lib/environment';
import { rateRequest } from './controls';
import styles from './rates.module.css';

type HistoryPage = {
  items: { id: string; fileName: string; createdAt: string }[];
  hasMore: boolean;
};

export function HotelExcelHistory({
  branchId,
  cityId,
}: {
  branchId: string;
  cityId: string;
}) {
  const [page, setPage] = useState(1);
  const [result, setResult] = useState<HistoryPage | null>(null);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (!branchId || !cityId) return;
    const controller = new AbortController();
    const params = new URLSearchParams({
      branchId,
      cityId,
      page: String(page),
    });
    void rateRequest<HistoryPage>('/import-source-files/history?' + params, {
      signal: controller.signal,
    })
      .then((data) => {
        if (!controller.signal.aborted) setResult(data);
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => controller.abort();
  }, [branchId, cityId, page, retry]);
  const changePage = (next: number) => {
    setResult(null);
    setPage(next);
  };
  return (
    <section className={styles.excelArchive} aria-label="اکسل‌های بارگذاری‌شده">
      <h2>اکسل‌های بارگذاری‌شده</h2>
      {!branchId || !cityId ? (
        <p>برای مشاهدهٔ فایل‌ها، شعبه و شهر را انتخاب کنید.</p>
      ) : failed ? (
        <div role="alert">
          دریافت فایل‌ها انجام نشد.{' '}
          <button
            type="button"
            onClick={() => {
              setFailed(false);
              setRetry((n) => n + 1);
            }}
          >
            تلاش دوباره
          </button>
        </div>
      ) : !result ? (
        <p role="status">در حال دریافت فایل‌ها…</p>
      ) : (
        <>
          {!result.items.length && (
            <p>برای این شعبه و شهر فایلی ثبت نشده است.</p>
          )}
          <ul>
            {result.items.map((file) => (
              <li key={file.id}>
                <FileSpreadsheet size={20} aria-hidden="true" />
                <bdi>{file.fileName}</bdi>
                <time dateTime={file.createdAt}>
                  {new Date(file.createdAt).toLocaleString('fa-IR', {
                    dateStyle: 'medium',
                    timeStyle: 'short',
                  })}
                </time>
                <a
                  className={styles.sourceLink}
                  href={
                    getPublicApiBaseUrl() +
                    '/reservations/hotel-rates/import-source-files/' +
                    encodeURIComponent(file.id) +
                    '/download'
                  }
                  aria-label={'دانلود ' + file.fileName}
                >
                  <Download size={15} aria-hidden="true" />
                  دانلود
                </a>
              </li>
            ))}
          </ul>
          {(page > 1 || result.hasMore) && (
            <nav
              aria-label="صفحه‌های اکسل"
              className="flex items-center justify-center gap-3"
            >
              <button
                type="button"
                disabled={page === 1}
                onClick={() => changePage(page - 1)}
              >
                قبلی
              </button>
              {page.toLocaleString('fa-IR')}
              <button
                type="button"
                disabled={!result.hasMore}
                onClick={() => changePage(page + 1)}
              >
                بعدی
              </button>
            </nav>
          )}
        </>
      )}
    </section>
  );
}
