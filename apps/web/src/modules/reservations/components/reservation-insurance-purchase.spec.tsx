import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import type { ReservationIntakeV1 } from '@nora/contracts';
import { ReservationInsurancePurchase } from './reservation-insurance-purchase';
it('opens the selected insurance service when a contract contains multiple policies', () => {
  const request = {
    snapshot: {
      serviceSelections: [
        {
          clientKey: 'first',
          kind: 'INSURANCE',
          titleSnapshot: 'First policy',
        },
        {
          clientKey: 'second',
          kind: 'INSURANCE',
          titleSnapshot: 'Second policy',
        },
      ],
    },
  } as unknown as ReservationIntakeV1;
  const html = renderToStaticMarkup(
    <ReservationInsurancePurchase
      request={request}
      serviceClientKey="second"
      onSaved={vi.fn()}
    />,
  );
  expect(html).toContain('Second policy');
  expect(html).not.toContain('First policy');
});
it('shows the provider price without manual insurance cost entry', () => {
  const request = {
    insurancePurchaseCosts: [
      {
        serviceClientKey: 'insurance',
        complete: true,
        prices: [{ amount: '125000', currencyCode: 'IRR' }],
      },
    ],
    snapshot: {
      serviceSelections: [
        { clientKey: 'insurance', kind: 'INSURANCE', titleSnapshot: 'Policy' },
      ],
    },
  } as unknown as ReservationIntakeV1;
  const html = renderToStaticMarkup(
    <ReservationInsurancePurchase request={request} onSaved={vi.fn()} />,
  );
  expect(html).toContain('هزینه کل خرید بیمه');
  expect(html).toContain('125,000');
  expect(html).not.toContain('ثبت خرید بیمه');
  expect(html).not.toContain('<input');
  expect(
    renderToStaticMarkup(
      <ReservationInsurancePurchase
        request={{
          ...request,
          snapshot: { ...request.snapshot, serviceSelections: [] },
        }}
        onSaved={vi.fn()}
      />,
    ),
  ).toBe('');
});
