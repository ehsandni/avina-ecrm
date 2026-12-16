import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import { ContractServiceSummary } from './contract-service-summary';
import { emptySalesForm, type SalesFormState } from '../model/sales-form';

vi.mock('@/i18n/locale-context', () => ({ useDisplayLanguage: () => 'fa' }));

const state: SalesFormState = {
  ...emptySalesForm,
  serviceKinds: ['VISA'],
  passengerComposition: { adults: 2, children: 1, infants: 0 },
};

it('shows the selected visa applicant count rather than the whole party and retains visa details', () => {
  const html = renderToStaticMarkup(
    <ContractServiceSummary
      state={{
        ...state,
        visaApplicantCount: 2,
        serviceDetails: { VISA: { notes: 'Visa note' } },
      }}
    />,
  );
  expect(html).toContain('تعداد متقاضیان ویزا');
  expect(html).toContain('2 نفر');
  expect(html).toContain('Visa note');
});

it('uses the same default and passenger limit as the visa form and saved payload', () => {
  expect(
    renderToStaticMarkup(<ContractServiceSummary state={state} />),
  ).toContain('3 نفر');
  expect(
    renderToStaticMarkup(
      <ContractServiceSummary state={{ ...state, visaApplicantCount: 9 }} />,
    ),
  ).toContain('3 نفر');
  expect(
    renderToStaticMarkup(
      <ContractServiceSummary state={{ ...state, serviceKinds: ['OTHER'] }} />,
    ),
  ).not.toContain('تعداد متقاضیان ویزا');
});
