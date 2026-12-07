'use client';
import Image from 'next/image';
import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { ScanLine, X as CloseIcon } from 'lucide-react';
import passportSpecimen from '../assets/passport-specimen.jpg';
import { parsePassport, type PassportFields } from '../lib/passport-mrz';
import {
  ImageDecodeError,
  readWithRecovery,
} from '../lib/passport-scan-recovery';
import type { Worker as OcrWorker } from 'tesseract.js';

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
async function readPassport(
  file: File,
  signal: AbortSignal,
  adaptive: boolean,
) {
  const { createWorker, OEM, PSM } = await import('tesseract.js');
  signal.throwIfAborted();
  const worker = await new Promise<OcrWorker>((resolve, reject) => {
    createWorker('mrz', OEM.LSTM_ONLY, {
      workerPath: '/passport-ocr/worker.min.js',
      workerBlobURL: false,
      corePath: '/passport-ocr/tesseract-core-lstm.wasm.js',
      langPath: '/passport-model',
      // Load the shipped model even when browser storage is unavailable or stale.
      cacheMethod: 'none',
      gzip: false,
      // Some language initialization failures only reach the error callback.
      errorHandler: reject,
    }).then(resolve, reject);
  });
  let bitmap: ImageBitmap | undefined;
  const stop = () => {
    bitmap?.close();
    void worker.terminate();
  };
  signal.addEventListener('abort', stop, { once: true });
  try {
    signal.throwIfAborted();
    try {
      bitmap = await createImageBitmap(file);
    } catch (error) {
      if (error instanceof DOMException && error.name === 'InvalidStateError')
        throw new ImageDecodeError();
      throw error;
    }
    const canvas = document.createElement('canvas');
    const maxDimension = adaptive ? 2800 : 2200;
    const scale = Math.min(
      adaptive ? 3 : 2,
      maxDimension / Math.max(bitmap.width, bitmap.height),
    );
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) throw Error();
    await worker.setParameters({
      tessedit_char_whitelist: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789<',
      tessedit_pageseg_mode: PSM.SINGLE_BLOCK,
      // Sauvola uses local contrast for shadows and uneven lighting.
      thresholding_method: adaptive ? '2' : '0',
    });
    // On a two-page spread the MRZ still spans the page width. Crop a
    // width-relative strip before deskewing so text above it cannot interfere.
    const stripTop = Math.max(0, height - Math.round(canvas.width * 0.24));
    for (const top of new Set([stripTop, Math.floor(height * 0.62), 0])) {
      signal.throwIfAborted();
      canvas.height = height - top;
      context.drawImage(bitmap, 0, -top, canvas.width, height);
      const { data } = await worker.recognize(canvas, { rotateAuto: true });
      const result = parsePassport(data.text);
      if (result) return result;
    }
    return null;
  } finally {
    bitmap?.close();
    signal.removeEventListener('abort', stop);
    await worker.terminate();
  }
}

async function scanAttempt(
  file: File,
  parent: AbortSignal,
  adaptive: boolean,
  limitMs: number,
) {
  parent.throwIfAborted();
  const attempt = new AbortController();
  const cancel = () => attempt.abort(parent.reason);
  parent.addEventListener('abort', cancel, { once: true });
  const timer = setTimeout(
    () => attempt.abort(new DOMException('Scan timed out', 'TimeoutError')),
    limitMs,
  );
  try {
    const stopped = new Promise<never>((_, reject) => {
      attempt.signal.addEventListener(
        'abort',
        () => reject(attempt.signal.reason),
        { once: true },
      );
    });
    return await Promise.race([
      readPassport(file, attempt.signal, adaptive),
      stopped,
    ]);
  } finally {
    clearTimeout(timer);
    parent.removeEventListener('abort', cancel);
  }
}

export function PassportScan({
  onApply,
  disabled = false,
  passengerLabel,
}: {
  onApply: (value: PassportFields) => void;
  disabled?: boolean;
  passengerLabel: string;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const gallery = useRef<HTMLInputElement>(null);
  const camera = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const request = useRef<AbortController | null>(null);
  const [values, setValues] = useState<PassportFields | null>(null);
  const [message, setMessage] = useState('');
  const [retryFile, setRetryFile] = useState<File | null>(null);
  useEffect(
    () => () => {
      request.current?.abort();
    },
    [],
  );
  function clear() {
    request.current?.abort();
    setValues(null);
    setRetryFile(null);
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
    setMessage('در حال خواندن پاسپورت…');
    try {
      const result = await readWithRecovery(
        job.signal,
        (adaptive, limitMs) => scanAttempt(file, job.signal, adaptive, limitMs),
        () => setMessage('در حال بررسی دوبارهٔ همین تصویر…'),
      );
      if (job.signal.aborted) return;
      if (!result) {
        setRetryFile(file);
        setMessage(
          'دو خط پایین گذرنامه کامل خوانده نشد. دوباره تلاش کنید یا عکس واضح‌تری بارگذاری کنید.',
        );
        return;
      }
      setValues(result);
      setMessage('مشخصات و سال تولد را با پاسپورت تطبیق دهید.');
    } catch (error) {
      if (job.signal.aborted) return;
      if (error instanceof ImageDecodeError) {
        setMessage(
          'مرورگر نتوانست این فایل را به‌عنوان عکس باز کند. تصویر را با فرمت JPG یا PNG انتخاب کنید.',
        );
      } else {
        setRetryFile(file);
        setMessage(
          error instanceof DOMException && error.name === 'TimeoutError'
            ? 'خواندن تصویر طول کشید. می‌توانید با همین تصویر دوباره تلاش کنید.'
            : 'ابزار خواندن گذرنامه در مرورگر اجرا نشد. با همین تصویر دوباره تلاش کنید.',
        );
      }
    } finally {
      if (request.current === job) request.current = null;
    }
  }
  function selectPhoto(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    void scan(file);
  }

  return (
    <>
      <button
        type="button"
        disabled={disabled}
        aria-label={`تکمیل با تصویر گذرنامه برای ${passengerLabel}`}
        title={`تکمیل با تصویر گذرنامه برای ${passengerLabel}`}
        className="inline-flex size-7 shrink-0 items-center justify-center rounded-md text-primary hover:bg-primary/10 focus-visible:outline-2 focus-visible:outline-primary"
        onClick={() => {
          dialog.current?.showModal();
          setOpen(true);
        }}
      >
        <ScanLine aria-hidden="true" className="size-4" />
      </button>
      <dialog
        ref={dialog}
        onClose={() => {
          clear();
          setOpen(false);
        }}
        aria-label="تکمیل با تصویر گذرنامه"
        dir="rtl"
        className="m-auto max-h-[92dvh] w-[28rem] max-w-[94vw] overflow-y-auto rounded-2xl border border-slate-200 bg-white p-0 text-slate-900 shadow-xl backdrop:bg-slate-950/45"
      >
        <header className="flex items-center justify-between border-b border-slate-100 px-5 py-3">
          <h2 className="flex items-center gap-2 text-base font-bold">
            <ScanLine className="size-5 text-blue-700" />
            تکمیل با تصویر گذرنامه
          </h2>
          <button
            type="button"
            aria-label="بستن"
            className="grid size-9 place-items-center rounded-lg hover:bg-slate-100"
            onClick={() => dialog.current?.close()}
          >
            <CloseIcon className="size-5" />
          </button>
        </header>
        <div className="grid gap-4 p-5">
          {open && !values && (
            <figure className="grid justify-items-center gap-3">
              {/* Government of Norway specimen, public domain: https://commons.wikimedia.org/wiki/File:Norwegian_Passport_Specimen.jpg */}
              <div className="relative w-full max-w-80">
                <Image
                  unoptimized
                  src={passportSpecimen}
                  width={1488}
                  height={1013}
                  sizes="(max-width: 380px) 80vw, 320px"
                  alt="نمونهٔ گذرنامه با کادر قرمز دور دو خط پایین صفحهٔ مشخصات"
                  className="block h-auto w-full rounded-lg"
                />
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-[3%] top-[76.7%] bottom-[8.4%] rounded border-[3px] border-red-600"
                />
              </div>
              <figcaption className="text-center text-sm leading-6">
                عکس صفحهٔ مشخصات گذرنامه را انتخاب کنید. دو خط داخل کادر قرمز
                باید کامل و خوانا باشند.
              </figcaption>
            </figure>
          )}
          <div className="grid gap-2">
            <input
              ref={gallery}
              type="file"
              accept="image/*"
              hidden
              onChange={selectPhoto}
            />
            <button
              type="button"
              className="rounded-xl border border-blue-600 px-4 py-2.5 text-sm font-bold text-blue-700 hover:bg-blue-50"
              onClick={() => gallery.current?.click()}
            >
              بارگذاری تصویر گذرنامه
            </button>
            <input
              ref={camera}
              type="file"
              accept="image/*"
              capture="environment"
              hidden
              onChange={selectPhoto}
            />
            <button
              type="button"
              className="hidden rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-bold [@media(hover:none)_and_(pointer:coarse)]:block"
              onClick={() => camera.current?.click()}
            >
              گرفتن عکس
            </button>
          </div>
          <p role="status" className="text-sm empty:hidden">
            {message}
          </p>
          {retryFile && (
            <button
              type="button"
              className="rounded-xl border border-blue-600 px-4 py-2 text-sm font-bold text-blue-700"
              onClick={() => void scan(retryFile)}
            >
              تلاش دوباره با همین تصویر
            </button>
          )}
          {values && (
            <>
              <dl className="grid grid-cols-2 gap-3 rounded-xl bg-slate-50 p-3 text-sm">
                {(Object.keys(labels) as (keyof PassportFields)[]).map(
                  (key) => (
                    <div key={key}>
                      <dt className="text-slate-600">{labels[key]}</dt>
                      <dd dir="ltr" className="text-right font-bold">
                        {values[key] || '—'}
                      </dd>
                    </div>
                  ),
                )}
              </dl>
              <button
                type="button"
                disabled={disabled}
                className="rounded-xl bg-blue-700 px-3 py-2 text-white"
                onClick={() => {
                  onApply(values);
                  dialog.current?.close();
                }}
              >
                تأیید و تکمیل فرم
              </button>
            </>
          )}
        </div>
      </dialog>
    </>
  );
}
