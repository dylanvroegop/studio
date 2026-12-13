import { NextResponse } from 'next/server';
import { geocodeContractorAddress } from '@/lib/contractor-geocode';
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
    return NextResponse.json(await geocodeContractorAddress(address), { headers: noStoreHeaders() });
  } catch {
    return NextResponse.json({ error: 'Adres koppelen mislukt. Probeer opnieuw.' }, { status: 502 });
  }
}
