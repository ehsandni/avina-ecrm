'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowLeft, FileSpreadsheet, FolderPen, Plus } from 'lucide-react';
import { HotelRatePacksWorkspace } from './packs-workspace';
import { HotelRateMode } from './hotel-rate-mode';
import styles from './hotel-rate-hub.module.css';

const sections = [
  {
    id: 'excel',
    title: 'ورودی اکسل نرخ‌ها',
    description: 'دریافت فایل، بررسی نرخ‌ها و ثبت بستهٔ هتل',
    icon: FileSpreadsheet,
  },
  {
    id: 'manual',
    title: 'بستهٔ جدید',
    description: 'انتخاب هتل، بازهٔ سفر و ثبت قیمت خرید',
    icon: Plus,
  },
  {
    id: 'existing',
    title: 'بسته‌های موجود',
    description: 'جست‌وجوی بسته‌ها، مشاهده و ویرایش نرخ‌ها',
    icon: FolderPen,
  },
] as const;
type Section = (typeof sections)[number]['id'];

export function HotelRateHub() {
  const router = useRouter();
  const [section, setSection] = useState<Section | null>(null);
  const [regularBusy, setBusy] = useState(false);
  const [combinedBusy, setCombinedBusy] = useState(false);
  const busy = regularBusy || combinedBusy;
  const [confirmExit, setConfirmExit] = useState(false);
  const [exitPage, setExitPage] = useState(false);
  const [newPackTotalMode, setNewPackTotalMode] = useState(false);
  const goBack = () => {
    if (window.history.length > 1) router.back();
    else router.push('/reservations');
  };
  const backButton = (
    <button
      type="button"
      disabled={busy}
      onClick={() => {
        if (busy) return;
        if (section) {
          setExitPage(true);
          setConfirmExit(true);
        } else goBack();
      }}
    >
      بازگشت
    </button>
  );
  return (
    <div className={styles.root} dir="rtl">
      {section ? (
        <>
          <header className={styles.heading}>
            <h1>{sections.find((item) => item.id === section)?.title}</h1>
            <div className={styles.actions}>
              {backButton}
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  if (busy) return;
                  setExitPage(false);
                  setConfirmExit(true);
                }}
              >
                بازگشت به نرخ هتل
              </button>
            </div>
          </header>
          {confirmExit && (
            <div role="alert" className={styles.panel}>
              <p>
                {exitPage
                  ? 'به صفحه قبل برگردید؟ تغییرات ذخیره‌نشده از بین می‌روند.'
                  : 'به صفحهٔ نرخ هتل برگردید؟ تغییرات ذخیره‌نشده از بین می‌روند.'}
              </p>
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  if (!busy) {
                    setConfirmExit(false);
                    if (exitPage) goBack();
                    else setSection(null);
                  }
                }}
              >
                تأیید
              </button>
              <button type="button" onClick={() => setConfirmExit(false)}>
                انصراف
              </button>
            </div>
          )}
          {section === 'manual' ? (
            <HotelRateMode
              disabled={busy}
              onBusyChange={setCombinedBusy}
              totalControl={
                <label className="flex items-center gap-2 rounded-xl border bg-surface px-4 py-3 font-semibold">
                  <input
                    type="checkbox"
                    checked={newPackTotalMode}
                    disabled={busy}
                    onChange={(event) =>
                      setNewPackTotalMode(event.target.checked)
                    }
                  />
                  بسته توتال
                </label>
              }
            >
              <HotelRatePacksWorkspace
                initialMode="manual"
                newPackTotalMode={newPackTotalMode}
                onBusyChange={setBusy}
              />
            </HotelRateMode>
          ) : (
            <HotelRatePacksWorkspace
              key={section}
              initialMode={section}
              onBusyChange={setBusy}
            />
          )}
        </>
      ) : (
        <>
          <header className={styles.heading}>
            <h1>قیمت خرید هتل</h1>
            {backButton}
          </header>
          <div className={styles.grid}>
            {sections.map(({ id, title, description, icon: Icon }) => (
              <button
                key={id}
                type="button"
                className={styles.card}
                data-section={id}
                onClick={() => {
                  setNewPackTotalMode(false);
                  setSection(id);
                }}
              >
                <div className={styles.cardHeading}>
                  <span className={styles.icon}>
                    <Icon size={28} aria-hidden="true" />
                  </span>
                  <h2>{title}</h2>
                </div>
                <p>{description}</p>
                <span className={styles.enter}>
                  ورود به بخش <ArrowLeft size={18} aria-hidden="true" />
                </span>
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
