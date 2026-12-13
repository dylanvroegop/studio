import type { ContractorCoords } from './contractor';

export async function geocodeContractorAddress(address: string): Promise<{ coords: ContractorCoords; address: string }> {
  const key = process.env.GOOGLE_GEOCODING_API_KEY?.trim() || process.env.GOOGLE_API_KEY?.trim() || process.env.ANTIGRAVITY_GOOGLE_API_KEY?.trim();
  if (!key) throw new Error('Adresherkenning is niet ingesteld op de server.');
  const params = new URLSearchParams({ address, key, region: 'nl', language: 'nl' });
  const response = await fetch('https://maps.googleapis.com/maps/api/geocode/json?' + params, { cache: 'no-store', signal: AbortSignal.timeout(8000) });
  const data = await response.json();
  const result = data.results?.[0];
  const location = result?.geometry?.location;
  if (!response.ok || data.status !== 'OK' || !location || result.partial_match || !['ROOFTOP', 'RANGE_INTERPOLATED'].includes(result.geometry?.location_type)
    || !Number.isFinite(location.lat) || !Number.isFinite(location.lng)) {
    throw new Error('Geen nauwkeurige locatie gevonden. Controleer straat, huisnummer en plaats.');
  }
  return { coords: { lat: location.lat, lng: location.lng }, address: result.formatted_address };
}
