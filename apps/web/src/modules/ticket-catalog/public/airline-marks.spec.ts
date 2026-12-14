import { describe, it, expect, vi } from 'vitest';
import { readTicketAirlineMarks } from './airline-marks';
describe('airline display logos', () => {
  it('uses the exact airline reference logo without Documents catalogue privileges', async () => {
    const get = vi.fn(async (path: string) =>
      path.includes('/logo')
        ? new Response(new Uint8Array([1, 2, 3]), {
            headers: { 'content-type': 'image/png' },
          })
        : Response.json({
            data: [
              {
                id: 'airline-id',
                name: 'Iran Airtour',
                code: 'B9',
                attributes: { englishName: 'Iran Airtour' },
              },
            ],
          }),
    );
    const marks = await readTicketAirlineMarks(['IRAN AIR TOUR'], get);
    expect(marks['IRAN AIR TOUR']?.logoDataUrl).toBe(
      'data:image/png;base64,AQID',
    );
    expect(get).toHaveBeenCalledWith('/master-data/airlines/airline-id/logo');
    expect(
      get.mock.calls.some(([path]) => path.startsWith('/documents/')),
    ).toBe(false);
  });
  it('keeps the carrier name when its logo read is denied', async () => {
    const get = vi.fn(async (path: string) =>
      path.includes('/logo')
        ? new Response(null, { status: 403 })
        : Response.json({
            data: [
              {
                id: 'airline-id',
                name: 'Test Air',
                code: 'TA',
                attributes: {},
              },
            ],
          }),
    );
    expect(await readTicketAirlineMarks(['Test Air'], get)).toEqual({
      'Test Air': { name: 'Test Air', code: 'TA' },
    });
  });
});

it('matches a short Excel carrier name only when the ERP match is unique', async () => {
  const carrier = {
    id: 'real',
    name: 'قطر ایرویز',
    code: 'QR',
    attributes: { englishName: 'Qatar Airways' },
  };
  const duplicate = { ...carrier, id: 'another', code: 'XX' };
  const lookup = (data: (typeof carrier)[]) =>
    vi.fn(async (path: string) =>
      path.endsWith('/logo')
        ? new Response(new Uint8Array([5]), {
            headers: { 'content-type': 'image/png' },
          })
        : Response.json({ data: path.includes('search=') ? [] : data }),
    );
  expect(
    (await readTicketAirlineMarks(['Qatar', 'قطر'], lookup([carrier])))['قطر']
      ?.code,
  ).toBe('QR');
  const get = lookup([carrier, duplicate]);
  expect(await readTicketAirlineMarks(['Qatar'], get)).toEqual({});
  expect(get.mock.calls.some(([path]) => path.endsWith('/logo'))).toBe(false);
});
