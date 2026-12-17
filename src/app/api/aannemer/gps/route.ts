import { GpsSyncError } from '@/lib/traccar-client-server';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { initFirebaseAdmin } from '@/firebase/admin';
import { resolveUid, noStoreHeaders } from '@/lib/bank-api-auth';
import { ensureDemoTrialActiveByUid } from '@/lib/demo-trial-server';
import { emptyContractor, mondayOf, todayAmsterdam } from '@/lib/contractor';
import { readContractorGpsWeek, syncContractorGps } from '@/lib/contractor-gps-server';

// Gebruik dezelfde Europese netwerkroute voor de GPS-controle en urenimport.
export const preferredRegion = 'fra1';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 120;
const input = z.object({ week: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(v => {
  const d = new Date(v + 'T12:00:00Z');
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === v && mondayOf(v) === v;
}).optional() });

export async function POST(request: Request): Promise<NextResponse> {
  const uid = await resolveUid(request).catch(() => null);
  if (!uid) return NextResponse.json({ error: 'Log opnieuw in.' }, { status: 401 });
  const blocked = await ensureDemoTrialActiveByUid(uid);
  if (blocked) return blocked;
  const parsed = input.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Ongeldige GPS-week.' }, { status: 400 });
  try {
    const { firestore } = initFirebaseAdmin();
    const week = parsed.data.week || mondayOf(todayAmsterdam());
    const sync = await syncContractorGps(firestore, uid, week);
    const [snapshot, gpsDays] = await Promise.all([
      firestore.doc(`users/${uid}/contractor/private`).get(), readContractorGpsWeek(firestore, uid, week),
    ]);
    const raw = snapshot.data();
    return NextResponse.json({ rev: raw?.rev || 0, data: raw?.data || emptyContractor(), invoiceWeeks: raw?.invoiceWeeks || {}, gpsDays, sync }, { headers: noStoreHeaders() });
  } catch (error) {
    console.error('[aannemer/gps]', error instanceof GpsSyncError ? error.reason : 'sync_failed');
    if (error instanceof GpsSyncError) {
      return NextResponse.json({error: error.message + ' Eerdere uren behouden.'}, {status:502, headers:noStoreHeaders()});
    }
    return NextResponse.json({ error: 'GPS bijwerken mislukt. Je ingevoerde uren zijn behouden; de app probeert het opnieuw.' }, { status: 502, headers: noStoreHeaders() });
  }
}
