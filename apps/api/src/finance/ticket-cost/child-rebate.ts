import { BadRequestException } from '@nestjs/common';
import { Prisma } from '@nora/database';
import { validTicketChildRebate } from '@nora/contracts';

// Compare against the exact invoice, not the rounded display price per seat.
export function readChildRebate(
  value: unknown = '0',
  invoice: Prisma.Decimal,
  seats: number | null,
) {
  if (
    typeof value !== 'string' ||
    !validTicketChildRebate(value, invoice.toFixed(4), seats)
  )
    throw new BadRequestException(
      'نرخ بازگشت کودک باید بین صفر و قیمت خرید یک صندلی باشد.',
    );
  return new Prisma.Decimal(value);
}
