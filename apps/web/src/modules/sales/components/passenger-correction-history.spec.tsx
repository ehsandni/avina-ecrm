import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { PassengerCorrectionChanges } from './passenger-correction-history';

it('labels both values of a passenger correction without exposing protected values', () => {
  const html = renderToStaticMarkup(
    <PassengerCorrectionChanges
      changes={[
        {
          customerId: 'first',
          name: 'مسافر اول',
          field: 'passportExpiryDate',
          before: '2030-01-03',
          after: '2031-02-04',
          masked: false,
        },
        {
          customerId: 'second',
          name: 'مسافر دوم',
          field: 'passportNumber',
          before: 'private-before',
          after: 'private-after',
          masked: true,
        },
      ]}
    />,
  );
  for (const label of ['مسافر', 'فیلد اصلاح‌شده', 'قبل', 'بعد']) {
    expect(html).toContain(`<th scope="col">${label}</th>`);
    expect(html.split(`data-column-label="${label}"`)).toHaveLength(3);
  }
  expect(html).toContain('dir="ltr">2030-01-03</td>');
  expect(html).toContain('dir="ltr">2031-02-04</td>');
  expect(html).not.toContain('private-');
  expect(html.split('محافظت‌شده')).toHaveLength(3);
});
