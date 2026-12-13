import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { TourPricingWorkspace } from './tour-pricing-workspace';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));

describe('tour package pricing workspace', () => {
  it('shows real draft and publication actions under Sales, disabled until a tour is selected', () => {
    const html = renderToStaticMarkup(<TourPricingWorkspace />);
    expect(html).toContain('فروش و ارتباط با مشتری · ماژول مدیریت قیمت');
    expect(html).toContain('بازه‌های ثبت‌شدهٔ هتل‌ها');
    expect(html).toMatch(/ساخت پکیج[\s\S]*بستن قیمت پکیج/);
    expect(html).toContain('قیمت خرید هتل‌های تور');
    expect(html).toContain('افزودن فیلد قیمت');
    expect(html).not.toContain('مبنای انتشار قیمت پکیج');
    expect(html).not.toContain('بزرگسال اتاق خانوادگی');
    expect(html).not.toContain('کودک اتاق خانوادگی');
    expect(html).not.toContain('ابتدا تور موردنظر را انتخاب کنید');
    expect(html).not.toContain('تورهای جاری و پیش‌رو');
    expect(html).not.toContain('نوبت برگزاری تور و بلیط‌ها');
    expect(html).toContain('پرواز بزرگسال');
    expect(html).toContain('پرواز کودک');
    expect(html).toContain('افزایش نرخ بیزینس');
    expect(html).toContain('کمیسیون');
    expect(html).toContain('درصدی');
    expect(html).toContain('مبلغ ثابت');
    expect(html).toContain('نوع کمیسیون');
    expect(html).toContain('ذخیره پیش‌نویس این بازه');
    expect(html).toContain('انتشار نسخهٔ قیمت پکیج');
    expect(html).toContain('disabled');
    expect(html).not.toContain('این پیش‌نویس را شما ویرایش کرده‌اید');
  });
});
