import { expect, test } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { CurrencyAmounts } from './workbench-performance';

test('keeps each amount with its currency and separates amounts without converting', () => {
  const html = renderToStaticMarkup(
    <CurrencyAmounts
      amounts={[
        { amount: '9065000000', currencyCode: 'IRR' },
        { amount: '15680', currencyCode: 'USD' },
      ]}
    />,
  );
  expect(html).toContain('۹٬۰۶۵٬۰۰۰٬۰۰۰');
  expect(html).toContain('۱۵٬۶۸۰');
  expect(html).toContain('﷼');
  expect(html).toContain('$');
  expect(html).toContain('>+</span>');
  expect(
    renderToStaticMarkup(
      <CurrencyAmounts amounts={[{ amount: '100', currencyCode: 'EUR' }]} />,
    ),
  ).not.toContain('>+</span>');
});
