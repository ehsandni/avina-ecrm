import { localizedMetadata } from '@/i18n/metadata';
import type { Metadata } from 'next';
import { connection } from 'next/server';
import { TicketPricesWorkspace } from '@/modules/sales/components/ticket-prices-workspace';

export async function generateMetadata(): Promise<Metadata> {
  return localizedMetadata({ title: 'قیمت گذاری پرواز' });
}

export default async function Page() {
  await connection();
  const hiddenOfferIds = (process.env.FLIGHT_PRICING_HIDDEN_OFFER_IDS ?? '')
    .split(',')
    .map((id) => id.trim())
    .filter(Boolean);
  return <TicketPricesWorkspace hiddenOfferIds={hiddenOfferIds} />;
}
