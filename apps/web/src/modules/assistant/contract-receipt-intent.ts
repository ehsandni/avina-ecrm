import { normalizeQuestion } from './question-text';

export function contractReceiptIntent(question: string) {
  const text = normalizeQuestion(question)
    .replace(/أ/gu, 'ا')
    .replace(/[،,؟?؛:.]/gu, ' ')
    .replace(/\s+/gu, ' ')
    .trim();
  if (
    /^(?:لطفا )?(?:شماره )?(?:آخرین|اخرین) قرارداد ثبت شده (?:و )?خدمات(?:ش)? (?:و )?مبلغ (?:به تفکیک|هر) ارز و وضعیت تسویه(?: ش| اش|ش)? (?:رو |را )?(?:بده|بگو|بنویس)$/u.test(
      text,
    )
  )
    return 'latest' as const;
  if (
    /^(?:لطفا )?(?:جمع|مجموع) (?:مبالغ )?(?:دریافت|وصولی)(?: های|های|ها| ها) (?:تایید ?شده|تاییدشده) (?:دو هفته|2 هفته|14 روز|چهارده روز) اخیر به تفکیک ارز (?:چقدر بوده|چقدره|چقدر است|رو بده|را بده)$/u.test(
      text,
    )
  )
    return 'receipts' as const;
  return null;
}
