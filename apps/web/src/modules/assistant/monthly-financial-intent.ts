import { historicalReportPeriod } from './historical-report-period';
import { normalizeQuestion } from './question-text';

const tehranYear = new Intl.DateTimeFormat('en-US-u-ca-persian-nu-latn', {
  year: 'numeric',
  timeZone: 'Asia/Tehran',
});
const matchQuestion =
  /^(?:لطفا )?(فروش ناخالص|فروش خالص|سود ناخالص)(?: قراردادها(?:ی)?| قراردادی)? (?:در )?(?:ماه )?([آ-ی]+)(?: (1[34]\d{2}|امسال|پارسال))? (.+)$/u;
const priceGoal =
  /^(?:(قبل از تخفیف|پیش از تخفیف|بعد از تخفیف|پس از تخفیف) )?(?:به تفکیک ارز )?(?:چقدر (?:بوده|بود|شد|است)|چقدره|را بگو|رو بگو)$/u;
const profitGoal =
  /^(?:بعد|پس) از کسر بهای تمام شده ثبت شده (?:به تفکیک ارز )?(?:چقدر (?:شد|بوده|است)|چقدره)(?: قراردادهای فاقد بهای تمام شده (?:رو|را) جدا بشمار)?$/u;

export function monthlyFinancialIntent(question: string, now = new Date()) {
  const matched = matchQuestion.exec(normalizeQuestion(question));
  if (!matched) return null;
  const [, kind, month, explicitYear, goal] = matched;
  const measure =
    kind === 'فروش ناخالص' ? 'gross' : kind === 'فروش خالص' ? 'net' : 'profit';
  const price = priceGoal.exec(goal!);
  if (
    measure === 'profit'
      ? !profitGoal.test(goal!)
      : !price ||
        (price[1] && (measure === 'gross') !== /^(قبل|پیش)/u.test(price[1]))
  )
    return null;
  const year =
    explicitYear && /^\d{4}$/u.test(explicitYear)
      ? Number(explicitYear)
      : Number(
          tehranYear.formatToParts(now).find((p) => p.type === 'year')?.value,
        ) - Number(explicitYear === 'پارسال');
  const period = historicalReportPeriod(month + ' ' + year);
  if (!period) return null;
  return { measure, period, asOf: now.toISOString(), title: kind! } as const;
}
