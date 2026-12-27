import type * as References from '../api/references';
import { expect, it, vi } from 'vitest';
import { preferredTicketBranch } from './publication-branch';
import { loadFlightOrigin } from './flight-origin';

const api = vi.hoisted(() => ({
  listReferences: vi.fn(),
  getActiveCityReference: vi.fn(),
  getTicketReference: vi.fn(),
}));
vi.mock('../api/references', async (original) => ({
  ...(await original<typeof References>()),
  ...api,
}));

it('prefers the authorized central office and leaves ambiguous alternatives unset', () => {
  const other = { id: '1', name: 'شعبه غرب', code: 'W' };
  const central = { id: '2', name: 'دفتر مرکزی', code: 'C' };
  expect(preferredTicketBranch([other, central])).toEqual(central);
  expect(preferredTicketBranch([other, { ...other, id: '3' }])).toBeUndefined();
  expect(preferredTicketBranch([other])).toEqual(other);
});

it('uses the exact IKA match and resolves its linked city and country', async () => {
  api.listReferences.mockResolvedValue({
    data: ['THR', 'IKA'].map((code) => ({
      resource: 'airports',
      id: code,
      code,
      name: code,
      status: 'active',
      attributes: { cityId: 'tehran' },
    })),
  });
  api.getActiveCityReference.mockResolvedValue({
    id: 'tehran',
    countryId: 'iran',
    active: true,
  });
  api.getTicketReference.mockResolvedValue({ id: 'iran', active: true });
  const result = await loadFlightOrigin(new AbortController().signal);
  expect(api.getActiveCityReference).toHaveBeenCalledWith('tehran');
  expect(api.getTicketReference).toHaveBeenCalledWith('countries', 'iran');
  expect(result?.airport).toMatchObject({ id: 'IKA', countryId: 'iran' });
});

it('leaves the origin editable when IKA is missing', async () => {
  api.listReferences.mockResolvedValue({ data: [] });
  expect(await loadFlightOrigin(new AbortController().signal)).toBeUndefined();
});
