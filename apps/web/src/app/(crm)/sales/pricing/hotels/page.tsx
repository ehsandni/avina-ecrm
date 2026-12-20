import { StandaloneHotelSalesWorkspace } from '@/modules/pricing-management/components/standalone-hotel-sales-workspace';
import { localizedMetadata } from '@/i18n/metadata';
export async function generateMetadata() {
  return localizedMetadata({ title: 'فروش هتل' });
}
export default function Page() {
  return <StandaloneHotelSalesWorkspace />;
}
