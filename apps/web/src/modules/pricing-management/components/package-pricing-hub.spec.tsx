import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { PackagePricingHub } from './package-pricing-hub';

describe('package pricing hub', () => {
  it('offers separate pricing and generator cards', () => {
    const html = renderToStaticMarkup(<PackagePricingHub />);

    expect(html).toContain('مدیریت پکیج');
    expect(html).toContain('پکیج‌های شناور');
    expect(html).toContain('href="/sales/pricing/floating"');
    expect(html).toContain('بستن پکیج');
    expect(html).toContain('پک جنریتور');
    expect(html).toContain('فروش هتل');
    expect(html).toContain('href="/sales/pricing/hotels"');
    expect(html).toContain('href="/sales/pricing/management"');
    expect(html).toContain('href="/sales/pricing/generator"');
  });
});
