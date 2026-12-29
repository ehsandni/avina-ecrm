import { describe, expect, it, vi } from 'vitest';
import { SalesCouponsController } from './sales-coupons.controller';
import {
  couponCode,
  seller,
  discountFor,
  grossAmount,
  identity,
  numberField,
  quote,
} from './sales-coupons';

const coupon = {
  kind: 'PERCENT',
  value: 15n,
  ceiling: 10000n,
  service: 'FLIGHT',
  minimum: 500n,
};
describe('shared sales coupons', () => {
  it('only lets a manager increase another seller’s daily limit', async () => {
    const actor = {
      userId: '00000000-0000-4000-8000-000000000001',
      permissions: ['sales.contracts.create', 'sales.contracts.read.all'],
    };
    const input = {
      seller: '00000000-0000-4000-8000-000000000002',
      daily: '400000000',
      day: '2026-12-29',
    };
    const client = {
      $queryRaw: vi
        .fn()
        .mockResolvedValueOnce([{ allowed: false }])
        .mockResolvedValue([{ allowed: true }]),
      $transaction: vi.fn(),
    };
    const controller = new SalesCouponsController({ client } as never);
    const request = { actor } as Parameters<typeof controller.extendDaily>[0];
    await expect(controller.extendDaily(request, input)).rejects.toThrow();
    await expect(
      controller.extendDaily(request, { ...input, seller: actor.userId }),
    ).rejects.toThrow();
    await expect(
      controller.extendDaily(request, { ...input, daily: '300000000' }),
    ).rejects.toThrow();
    expect(client.$transaction).not.toHaveBeenCalled();
    const tx = {
      $queryRaw: vi.fn().mockResolvedValue([{ id: input.seller }]),
      $executeRaw: vi.fn().mockResolvedValueOnce(1).mockResolvedValueOnce(0),
    };
    client.$transaction.mockImplementation((run) => run(tx));
    await expect(controller.extendDaily(request, input)).resolves.toEqual({
      ok: true,
    });
    expect(tx.$executeRaw.mock.calls[0]).toEqual(
      expect.arrayContaining([
        input.seller,
        actor.userId,
        400000000n,
        input.day,
      ]),
    );
    await expect(controller.extendDaily(request, input)).rejects.toThrow(
      'سقف امروز',
    );
  });
  it('prevents website integrations from managing coupons with order creation privileges', () => {
    vi.stubEnv(
      'SITE_COMMERCE_BINDINGS',
      JSON.stringify({ nss: { userId: 'site-account' } }),
    );
    try {
      expect(() =>
        seller({
          userId: 'site-account',
          branchIds: [],
          sessionId: 's',
          permissions: ['sales.contracts.create'],
        }),
      ).toThrow();
    } finally {
      vi.unstubAllEnvs();
    }
  });
  it('uses the same mobile identity across storefronts', () => {
    expect(identity('09123456789')).toBe(identity('+98 912-345-6789'));
    expect(() => identity('')).toThrow();
    expect(couponCode(' sh-24 ')).toBe('SH-24');
    expect(() => couponCode('*')).toThrow();
  });
  it('computes one discount on whole IRR sums and respects the cap', () => {
    const gross = grossAmount([
      { currencyCode: 'IRR', amount: '505.00' },
      { currencyCode: 'IRR', amount: '501' },
    ]);
    expect(discountFor(coupon, gross, 'FLIGHT')).toBe(150n);
    expect(discountFor(coupon, 100000n, 'FLIGHT')).toBe(10000n);
    expect(
      discountFor({ ...coupon, kind: 'AMOUNT', service: 'ALL' }, 600n, 'TOUR'),
    ).toBe(15n);
  });
  it('rejects invalid amounts, mixed currencies, scope and minimum violations', () => {
    for (const n of [null, '', NaN, -5, 0, '0.5', '2e4', true])
      expect(() => numberField(n)).toThrow();
    expect(() =>
      grossAmount([{ currencyCode: 'USD', amount: '25' }]),
    ).toThrow();
    expect(() => discountFor(coupon, 499n, 'FLIGHT')).toThrow();
    expect(() => discountFor(coupon, 600n, 'HOTEL')).toThrow();
    expect(() =>
      discountFor({ ...coupon, kind: 'AMOUNT', value: 600n }, 600n, 'FLIGHT'),
    ).toThrow();
  });
  it('allows preview only for eligible customers within the shared allowance', async () => {
    const preview = (overrides = {}, counters = {}) => {
      const results = [
        [{ seller: 's' }],
        [
          {
            ...coupon,
            approved_by: 's',
            uses: 2,
            per_customer: 1,
            expires_at: new Date(Date.now() + 60000),
            ...overrides,
          },
        ],
        [
          {
            all_count: 0n,
            mine: 0n,
            budget: 100n,
            spent: 0n,
            today: 0n,
            daily: 300000000n,
            ...counters,
          },
        ],
      ];
      return quote(
        { $queryRaw: async () => results.shift() } as unknown as Parameters<
          typeof quote
        >[0],
        { code: 'test', phone: '09123456789' },
        600n,
        'FLIGHT',
      );
    };
    await expect(preview()).resolves.toEqual({
      code: 'TEST',
      gross: '600',
      discount: '90',
      net: '510',
    });
    await expect(preview({}, { today: 299999910n })).resolves.toMatchObject({
      discount: '90',
    });
    await expect(preview({}, { today: 299999911n })).rejects.toThrow('امروز');
    await expect(
      preview({}, { today: 299999911n, daily: 400000000n }),
    ).resolves.toMatchObject({ discount: '90' });
    for (const condition of [
      { approved_by: null },
      { disabled_by: 's' },
      { expires_at: new Date(0) },
    ])
      await expect(preview(condition)).rejects.toThrow();
    for (const count of [{ all_count: 2n }, { mine: 1n }, { spent: 11n }])
      await expect(preview({}, count)).rejects.toThrow();
  });
});
