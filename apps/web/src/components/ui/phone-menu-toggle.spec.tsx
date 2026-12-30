import { renderToStaticMarkup } from 'react-dom/server';
import { Menu } from 'lucide-react';
import { describe, expect, it } from 'vitest';
import { PhoneFilterToggle, PhoneMenuToggle } from './phone-menu-toggle';

describe('phone disclosures', () => {
  it('exposes the current section and expansion state without submitting the form', () => {
    const html = renderToStaticMarkup(
      <PhoneMenuToggle
        controls="finance-sections"
        icon={Menu}
        label="حسابداری"
        current="اسناد"
        open
        onToggle={() => undefined}
      />,
    );
    expect(html).toContain('type="button"');
    expect(html).toContain('aria-controls="finance-sections"');
    expect(html).toContain('aria-expanded="true"');
    expect(html).toContain('اسناد');
  });

  it('advertises applied criteria even with the filters folded', () => {
    const html = renderToStaticMarkup(<PhoneFilterToggle active={3} />);
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain('فیلترهای بیشتر');
    expect(html).toContain('۳');
    expect(
      renderToStaticMarkup(<PhoneFilterToggle active={0} />),
    ).not.toContain('>۰<');
  });
});
