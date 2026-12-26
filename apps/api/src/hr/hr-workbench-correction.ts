import { BadRequestException } from '@nestjs/common';
import { isoDate } from './hr.validation';

// The deployed dialog writes these three fixed lines before the employee's note.
// Only the exact header of an assigned correction can identify the old and new punch.
export function parseWorkbenchCorrection(description: string) {
  const header =
    /^اصلاح تردد\r?\nتردد اشتباه: (\d{4}-\d{2}-\d{2}) ((?:[01]\d|2[0-3]):[0-5]\d)\r?\nتردد واقعی: (\d{4}-\d{2}-\d{2}) ((?:[01]\d|2[0-3]):[0-5]\d)(?:\r?\n|$)/u.exec(
      description,
    );
  if (!header || header[1] !== header[3] || header[2] === header[4])
    throw new BadRequestException(
      'تاریخ و ساعت تردد را بررسی کنید. تغییر روز نیازمند بررسی منابع انسانی است.',
    );
  isoDate(header[1]);
  return { date: header[1]!, wrong: header[2]!, actual: header[4]! };
}
