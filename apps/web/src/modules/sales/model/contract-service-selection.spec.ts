import { describe, expect, it } from 'vitest';
import type { SalesServiceKind, TourDepartureV1 } from '@nora/contracts';
import { emptySalesForm, salesPayload } from './sales-form';
import {
  clearTourServiceSelection,
  isTourServiceSelection,
  toggleContractAdditionalService,
  toggleContractService,
} from './contract-service-selection';

describe('exclusive contract tour selection', () => {
  it('immediately replaces manual selections when tour is selected, before a departure is chosen', () => {
    const state = {
      ...emptySalesForm,
      serviceKinds: ['FLIGHT', 'HOTEL'] as SalesServiceKind[],
      additionalServices: ['CITY_TOUR' as const],
    };
    const next = { ...state, ...toggleContractService(state, 'TOUR') };
    expect(next.serviceKinds).toEqual(['TOUR']);
    expect(next.additionalServices).toEqual([]);
    expect(isTourServiceSelection(next)).toBe(true);
    expect(state.serviceKinds).toEqual(['FLIGHT', 'HOTEL']);
  });
  it.each([
    'FLIGHT',
    'HOTEL',
    'TRANSFER',
    'VISA',
    'INSURANCE',
    'BUS',
    'TRAIN',
    'OTHER',
  ] as const)('rejects adding %s to tour mode', (kind) => {
    expect(
      toggleContractService(
        { ...emptySalesForm, serviceKinds: ['TOUR'] },
        kind,
      ),
    ).toEqual({});
    expect(
      toggleContractService(
        {
          ...emptySalesForm,
          serviceKinds: ['FLIGHT'],
          tour: { id: 'tour' } as TourDepartureV1,
        },
        kind,
      ),
    ).toEqual({});
  });
  it('prevents optional standalone services from modifying a bundle', () => {
    expect(
      toggleContractAdditionalService(
        { ...emptySalesForm, serviceKinds: ['TOUR'] },
        'CITY_TOUR',
      ),
    ).toEqual({});
  });
  it('deselects a real tour whose serviceKinds contain only derived package services and discards stale quote provenance', () => {
    const state = {
      ...emptySalesForm,
      customerId: 'buyer',
      passengers: [
        {
          customerId: 'person',
          displayName: 'Synthetic',
          birthDate: '2000-01-01',
        },
      ],
      serviceKinds: ['FLIGHT', 'HOTEL'] as SalesServiceKind[],
      tour: {
        id: 'tour',
        version: 1,
        package: { name: 'Synthetic' },
      } as TourDepartureV1,
      packageSaleAvailable: true,
      publishedPackageHotelIds: ['hotel'],
      contractPrices: [{ amount: '900', currencyCode: 'USD' }],
      ticket: {
        ...emptySalesForm.ticket,
        outboundOfferId: 'bundle-flight',
        amount: '900',
      },
      hotel: { ...emptySalesForm.hotel, hotelId: 'bundle-hotel' },
    };
    const next = { ...state, ...toggleContractService(state, 'TOUR') };
    expect(isTourServiceSelection(next)).toBe(false);
    expect(next.tour).toBeUndefined();
    expect(next.packageSaleAvailable).toBeUndefined();
    expect(next.publishedPackageHotelIds).toBeUndefined();
    expect(next.serviceKinds).toEqual([]);
    expect(next.contractPrices).toEqual([]);
    expect(next.ticket.outboundOfferId).toBe('');
    expect(next.hotel.hotelId).toBe('');
    expect(next.customerId).toBe('buyer');
    expect(next.passengers).toEqual(state.passengers);
    const independent = { ...next, ...toggleContractService(next, 'OTHER') };
    expect(independent.serviceKinds).toEqual(['OTHER']);
    expect(() => salesPayload(independent)).toThrow(
      'قیمت تمام خدمات را کامل کنید.',
    );
  });
  it('preserves existing flight-direction and mutually exclusive ground-transport rules', () => {
    const state = {
      ...emptySalesForm,
      serviceKinds: ['BUS', 'HOTEL'] as SalesServiceKind[],
    };
    const next = { ...state, ...toggleContractService(state, 'FLIGHT') };
    expect(next.serviceKinds).toEqual(['HOTEL', 'FLIGHT']);
    expect(next.serviceDirections?.FLIGHT).toEqual(['OUTBOUND', 'RETURN']);
    expect(toggleContractService(next, 'TRAIN')).toEqual({});
    expect(clearTourServiceSelection(next).tour).toBeUndefined();
  });
});
