'use client';
import { useEffect, useRef, useState } from 'react';
import { parsePassport, type PassportFields } from '../lib/passport-mrz';

const labels: Record<keyof PassportFields, string> = {
  passportFirstName: 'نام لاتین',
  passportLastName: 'نام خانوادگی لاتین',
  passportNumber: 'شماره پاسپورت',
  nationalityCode: 'ملیت',
  passportIssuingCountryCode: 'کشور صادرکننده',
  gender: 'جنسیت',
  birthDate: 'تاریخ تولد',
  passportExpiryDate: 'انقضای پاسپورت',
};

// Recognition weights: DoubangoTelecom/tesseractMRZ, tessdata_fast/mrz.traineddata at
// 1e7adfecda5f3c9ae1fb12cf6b4b8c3958c63e46. License is alongside the model.
async function readPassport(file: File, signal: AbortSignal) {
  const { createWorker, OEM, PSM } = await import('tesseract.js');
  signal.throwIfAborted();
  const worker = await createWorker('mrz', OEM.LSTM_ONLY, {
    workerPath: '/passport-ocr/worker.min.js',
    workerBlobURL: false,
    corePath: '/passport-ocr/tesseract-core-lstm.wasm.js',
    langPath: '/passport-model',
    gzip: false,
    errorHandler: () => {}, // The rejected recognition promise is handled by the dialog.
  });
  const stop = () => {
    void worker.terminate();
  };
  signal.addEventListener('abort', stop, { once: true });
  let bitmap: ImageBitmap | undefined;
  try {
    signal.throwIfAborted();
    bitmap = await createImageBitmap(file);
    const canvas = document.createElement('canvas');
    const scale = Math.min(2, 2200 / Math.max(bitmap.width, bitmap.height));
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext('2d');
    if (!context) throw Error();
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    await worker.setParameters({
      tessedit_char_whitelist: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789<',
      tessedit_pageseg_mode: PSM.SINGLE_BLOCK,
    });
    for (const top of [Math.floor(canvas.height * 0.62), 0]) {
      signal.throwIfAborted();
      const { data } = await worker.recognize(canvas, {
        rotateAuto: true,
        rectangle: {
          left: 0,
          top,
          width: canvas.width,
          height: canvas.height - top,
        },
      });
      const result = parsePassport(data.text);
      if (result) return result;
    }
    throw Error();
  } finally {
    bitmap?.close();
    signal.removeEventListener('abort', stop);
    await worker.terminate();
  }
}

export function PassportScan({
  onApply,
  disabled = false,
}: {
  onApply: (value: PassportFields) => void;
  disabled?: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const request = useRef<AbortController | null>(null);
  const timeout = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [values, setValues] = useState<PassportFields | null>(null);
  const [message, setMessage] = useState('');
  useEffect(
    () => () => {
      clearTimeout(timeout.current);
      request.current?.abort();
    },
    [],
  );
  function clear() {
    clearTimeout(timeout.current);
    request.current?.abort();
    setValues(null);
    setMessage('');
  }
  async function scan(file?: File) {
    if (!file) return;
    clear();
    if (file.size > 15 * 1024 * 1024) {
      setMessage('عکس کوچک‌تر از ۱۵ مگابایت انتخاب کنید.');
      return;
    }
    const job = new AbortController();
    request.current = job;
    timeout.current = setTimeout(() => {
      job.abort();
      setMessage(
        'خواندن عکس طول کشید. دوباره عکس بگیرید یا اطلاعات را دستی وارد کنید.',
      );
    }, 60000);
    setMessage('در حال خواندن پاسپورت…');
    try {
      const result = await readPassport(file, job.signal);
      if (!job.signal.aborted) {
        setValues(result);
        setMessage('مشخصات و سال تولد را با پاسپورت تطبیق دهید.');
      }
    } catch {
      if (!job.signal.aborted)
        setMessage(
          'عکس پاسپورت خوانا نیست. لطفاً عکس واضحی از دو خط پایین پاسپورت را دوباره آپلود کنید.',
        );
    } finally {
      if (request.current === job) clearTimeout(timeout.current);
    }
  }
  return (
    <>
      <button
        type="button"
        disabled={disabled}
        className="rounded-lg border px-2 py-1 text-sm"
        onClick={() => dialog.current?.showModal()}
      >
        اسکن پاسپورت
      </button>
      <dialog
        ref={dialog}
        onClose={clear}
        aria-label="اسکن پاسپورت"
        dir="rtl"
        className="m-auto w-96 max-w-[94vw] rounded-xl border bg-white p-4 text-slate-900 shadow-lg backdrop:bg-black/40"
      >
        <p className="mb-3 text-sm">
          عکس دو خط پایین صفحهٔ مشخصات پاسپورت را انتخاب کنید.
        </p>
        <div className="flex flex-wrap gap-2">
          {['انتخاب عکس', 'گرفتن عکس'].map((title, index) => (
            <label
              key={title}
              className="cursor-pointer rounded-lg border px-3 py-2 text-sm focus-within:ring-2"
            >
              {title}
              <input
                type="file"
                className="sr-only"
                accept="image/*"
                capture={index === 1 ? 'environment' : undefined}
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  event.target.value = '';
                  void scan(file);
                }}
              />
            </label>
          ))}
        </div>
        <p role="status" className="my-2 text-sm">
          {message}
        </p>
        {values && (
          <dl className="grid grid-cols-2 gap-1 text-sm">
            {(Object.keys(labels) as (keyof PassportFields)[]).map((key) => (
              <div key={key}>
                <dt>{labels[key]}</dt>
                <dd dir="ltr">{values[key] || '—'}</dd>
              </div>
            ))}
          </dl>
        )}
        <div className="mt-4 flex gap-2">
          {values && (
            <button
              type="button"
              disabled={disabled}
              className="rounded-lg bg-blue-700 px-3 py-1 text-white"
              onClick={() => {
                onApply(values);
                dialog.current?.close();
              }}
            >
              تأیید و تکمیل فرم
            </button>
          )}
          <button
            type="button"
            className="rounded-lg border px-3 py-1"
            onClick={() => dialog.current?.close()}
          >
            بستن
          </button>
        </div>
      </dialog>
    </>
  );
}
