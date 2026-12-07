import { NextResponse } from 'next/server';
import { resolveUid, noStoreHeaders } from '@/lib/bank-api-auth';
import { ensureDemoTrialActiveByUid } from '@/lib/demo-trial-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export async function POST(request: Request) {
  const uid = await resolveUid(request).catch(() => null);
  if (!uid) return NextResponse.json({ error: 'Log opnieuw in.' }, { status: 401 });
  const blocked = await ensureDemoTrialActiveByUid(uid);
  if (blocked) return blocked;
  try {
    const body = await request.json().catch(() => null);
    const address = typeof body?.address === 'string' ? body.address.trim() : '';
    if (!address || address.length > 300) return NextResponse.json({ error: 'Vul een volledig adres in.' }, { status: 400 });
    const key = process.env.GOOGLE_GEOCODING_API_KEY?.trim() || process.env.GOOGLE_API_KEY?.trim() || process.env.ANTIGRAVITY_GOOGLE_API_KEY?.trim();
    if (!key) return NextResponse.json({ error: 'Geocoding is niet ingesteld. Je kunt GPS op locatie vastleggen.' }, { status: 503 });
    const params = new URLSearchParams({ address, key, region: 'nl', language: 'nl' });
    const response = await fetch('https://maps.googleapis.com/maps/api/geocode/json?' + params, { cache: 'no-store', signal: AbortSignal.timeout(10000) });
    const data = await response.json();
    const result = data.results?.[0];
    const location = result?.geometry?.location;
    if (!response.ok || data.status !== 'OK' || !location || result.partial_match || !['ROOFTOP', 'RANGE_INTERPOLATED'].includes(result.geometry?.location_type)
        || !Number.isFinite(location.lat) || !Number.isFinite(location.lng)) {
      return NextResponse.json({ error: 'Geen voldoende nauwkeurig adres gevonden. Controleer het huisnummer of leg GPS op locatie vast.' }, { status: 422 });
    }
    return NextResponse.json({ coords: { lat: location.lat, lng: location.lng }, address: result.formatted_address }, { headers: noStoreHeaders() });
  } catch {
    return NextResponse.json({ error: 'Adres koppelen mislukt. Probeer opnieuw.' }, { status: 502 });
  }
}
