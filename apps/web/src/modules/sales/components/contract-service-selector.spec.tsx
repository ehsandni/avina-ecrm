import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import type { TourDepartureV1 } from '@nora/contracts';
import { emptySalesForm, type SalesFormState } from '../model/sales-form';
import { ContractServiceSelector } from './contract-service-selector';

function render(state: SalesFormState) {
  return renderToStaticMarkup(
    <ContractServiceSelector
      state={state}
      onToggle={vi.fn()}
      onToggleAdditional={vi.fn()}
      onToggleDirection={vi.fn()}
    />,
  );
}
function checkboxes(html: string) {
  return [...html.matchAll(/<button[^>]*role="checkbox"[^>]*>/g)].map(
    ([text]) => text,
  );
}
it('keeps all eleven choices visible and groups transport/stays separately from extras', () => {
  const html = render(emptySalesForm);
  expect(checkboxes(html)).toHaveLength(11);
  expect(html).toContain('رفت‌وآمد و اقامت');
  expect(html).toContain('خدمات تکمیلی');
  expect(html.indexOf('aria-label="تور"')).toBeLessThan(
    html.indexOf('aria-label="بلیط پرواز"'),
  );
});
it.each([
  { ...emptySalesForm, serviceKinds: ['TOUR'] },
  {
    ...emptySalesForm,
    serviceKinds: ['FLIGHT', 'HOTEL'],
    tour: { id: 'tour' } as TourDepartureV1,
  },
] as SalesFormState[])(
  'keeps tour selected and removable before and after a departure is chosen',
  (state) => {
    const html = render(state);
    const controls = checkboxes(html);
    const tour = controls.find((text) => text.includes('aria-label="تور"'))!;
    expect(tour).toContain('aria-checked="true"');
    expect(tour).not.toContain('disabled');
    expect(
      controls.filter((text) => !text.includes('aria-label="تور"')),
    ).toHaveLength(10);
    expect(controls.filter((text) => text.includes('disabled'))).toHaveLength(
      10,
    );
    expect(html).not.toContain('id="sales-directions-FLIGHT"');
  },
);
it('keeps separate departure and return controls available for standalone flights', () => {
  const html = render({
    ...emptySalesForm,
    serviceKinds: ['FLIGHT'],
    serviceDirections: { FLIGHT: ['OUTBOUND'] },
  });
  expect(html).toContain('id="sales-directions-FLIGHT"');
  expect(html).toContain('رفت');
  expect(html).toContain('برگشت');
});
