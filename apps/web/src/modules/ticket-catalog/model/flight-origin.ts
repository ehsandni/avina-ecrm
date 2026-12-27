import {
  asReference,
  getActiveCityReference,
  getTicketReference,
  listReferences,
} from '../api/references';

export async function loadFlightOrigin(signal: AbortSignal) {
  const { data } = await listReferences('airports', 'IKA', 1, signal);
  const row = data.find(
    (item) =>
      String(item.attributes.iataCode || item.code)
        .trim()
        .toUpperCase() === 'IKA',
  );
  const airport = row && asReference(row);
  if (!airport?.active || !airport.cityId || signal.aborted) return;
  const city = await getActiveCityReference(airport.cityId);
  if (!city?.countryId || signal.aborted) return;
  const country = await getTicketReference('countries', city.countryId);
  if (!country?.active || signal.aborted) return;
  return { country, city, airport: { ...airport, countryId: country.id } };
}
