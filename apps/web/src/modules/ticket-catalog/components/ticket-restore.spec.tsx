import type * as ReactModule from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, expect, it, vi } from 'vitest';
import type * as AccessModule from '@/modules/iam/access-context';
import { catalogStorageKey, emptyInput } from '../model/preview';
import { TicketWorkspace } from './ticket-workspace';

const mocks = vi.hoisted(() => ({
  effects: [] as (() => void | (() => void))[],
  managedOffers: vi.fn(async () => ({ data: [] })),
  publishOffer: vi.fn(),
}));
vi.mock('react', async (original) => ({
  ...(await original<typeof ReactModule>()),
  useEffect: (effect: () => void | (() => void)) => mocks.effects.push(effect),
}));
vi.mock('@/modules/iam/access-context', async (original) => ({
  ...(await original<typeof AccessModule>()),
  useScreenAccess: () => () => true,
}));
vi.mock('./flight-load-grid', () => ({ FlightLoadGrid: () => null }));
vi.mock('../api/tours', () => ({ toursApi: mocks }));
vi.mock('@/lib/environment', () => ({
  getPublicApiBaseUrl: () => 'https://api.test',
}));
vi.mock('@/lib/auth-session', () => ({
  refreshAuthenticatedSession: async () => ({
    user: { branches: [{ id: 'first-branch' }] },
  }),
}));

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  mocks.effects.length = 0;
});

it('reads inventory without republishing stale browser flights on entry or periodic refresh', async () => {
  vi.useFakeTimers();
  const definition = emptyInput();
  Object.assign(definition.segments[0]!, {
    airlineId: 'airline',
    flightNumber: '100',
    originCityId: 'origin',
    destinationCityId: 'destination',
    departureAt: '2099-01-01T04:00:00Z',
    arrivalAt: '2099-01-01T07:00:00Z',
  });
  const getItem = vi.fn(() =>
    JSON.stringify({
      products: [
        { id: 'old-flight', version: 1, status: 'active', definition },
      ],
      references: [
        { id: 'airline', kind: 'airline', name: 'Test Air', active: true },
      ],
    }),
  );
  vi.stubGlobal('localStorage', { getItem });
  vi.stubGlobal('window', globalThis);
  renderToStaticMarkup(<TicketWorkspace />);
  const cleanups = mocks.effects.map((effect) => effect());
  try {
    await vi.advanceTimersByTimeAsync(60_000);
    expect(getItem).toHaveBeenCalledWith(catalogStorageKey);
    expect(mocks.publishOffer).not.toHaveBeenCalled();
    expect(mocks.managedOffers).toHaveBeenCalledTimes(2);
    expect(mocks.managedOffers).toHaveBeenCalledWith(true);
  } finally {
    for (const cleanup of cleanups) cleanup?.();
  }
});
