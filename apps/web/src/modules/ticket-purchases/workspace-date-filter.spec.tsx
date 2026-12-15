import { expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { TicketPurchaseWorkspace } from './workspace';

it('renders accessible flight-day bounds alongside existing search and purchase-status controls', () => {
  const html = renderToStaticMarkup(<TicketPurchaseWorkspace />);
  expect(html).toContain('aria-label="از تاریخ پرواز"');
  expect(html).toContain('aria-label="تا تاریخ پرواز"');
  expect(html).toContain('aria-label="جست‌وجوی پرواز"');
  expect(html).toContain('aria-label="وضعیت خرید"');
  expect(html).toContain('flightView=registered');
  expect(html).not.toContain('role="alert"');
});

it('opens a dedicated price list with registered purchase filters and export', () => {
  const html = renderToStaticMarkup(<TicketPurchaseWorkspace registered />);
  expect(html).toContain('قیمت‌های ثبت‌شده خرید پرواز');
  expect(html).toContain('خروجی Excel');
  expect(html).toContain('بازگشت به خرید پرواز');
  expect(html).toContain('تأمین‌کننده');
  expect(html).toContain('مقصد');
  expect(html).toContain('ارز');
  expect(html).not.toContain('value="UNPRICED"');
});
