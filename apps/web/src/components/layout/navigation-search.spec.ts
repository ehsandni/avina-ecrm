import { describe, expect, it } from 'vitest';
import { navigationItems } from '@/lib/navigation';
import { searchNavigation } from './navigation-search';

describe('quick access in the ERP shell', () => {
  it('keeps every primary module available and avoids duplicate links', () => {
    const links = searchNavigation('', false, () => true).map(
      (item) => item.href,
    );
    expect(links).toEqual(
      expect.arrayContaining(navigationItems.map((item) => item.href)),
    );
    expect(new Set(links).size).toBe(links.length);
  });
  it('finds the image editor across Persian and Arabic keyboards and English', () => {
    const allowed = (href: string) => href === '/sales/pricing/generator';
    for (const query of [
      'پکیج‌ساز',
      'پكيج ساز',
      'خروجی تصویر',
      'IMAGE EXPORT',
    ]) {
      expect(searchNavigation(query, false, allowed)).toMatchObject([
        { href: '/sales/pricing/generator', title: 'پکیج‌ساز و خروجی تصویر' },
      ]);
    }
  });
  it('does not expose child routes based only on parent access', () => {
    const sales = (href: string) => href === '/sales';
    expect(
      searchNavigation('contract', true, sales).some(
        (item) => item.href === '/sales/contracts/new',
      ),
    ).toBe(false);
    expect(searchNavigation('', true, () => false)).toEqual([]);
    expect(
      searchNavigation(
        'نامه‌های ورودی',
        true,
        (href) => href === '/correspondence/incoming',
      ),
    ).toMatchObject([
      { href: '/correspondence/incoming', title: 'Incoming letters' },
    ]);
  });
});
