import { ConflictException } from '@nestjs/common';

const day = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Tehran',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});
// Hotel stay dates are stored as SQL DATE (UTC midnight), not instants.
export function assertRateEditable(checkIn: Date | string, now = new Date()) {
  const start =
    typeof checkIn === 'string' ? checkIn : checkIn.toISOString().slice(0, 10);
  if (start < day.format(now))
    throw new ConflictException(
      'بازه‌های با تاریخ ورود گذشته فقط قابل مشاهده‌اند.',
    );
}
