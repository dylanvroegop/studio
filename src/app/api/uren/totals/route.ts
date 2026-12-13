import { readHourTotals } from '@/lib/hours-server';
import { NextResponse } from 'next/server';
import { initFirebaseAdmin } from '@/firebase/admin';
import { ensureDemoTrialActiveByUid } from '@/lib/demo-trial-server';

import { isValidReportStart, KOSTEN_REPORT_START } from '@/lib/kosten-report-period';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  try {
    const header = request.headers.get('authorization') || '';
    const { auth } = initFirebaseAdmin();
    const decoded = header.startsWith('Bearer ') ? await auth.verifyIdToken(header.slice(7)).catch(() => null) : null;
    if (!decoded?.uid) return NextResponse.json({ ok: false }, { status: 401 });
    const blocked = await ensureDemoTrialActiveByUid(decoded.uid);
    if (blocked) return blocked;
    const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Amsterdam' }).format(new Date());
    const startDate = new URL(request.url).searchParams.get('startDate') ?? KOSTEN_REPORT_START;
    if (!isValidReportStart(startDate, today)) return NextResponse.json({ ok: false, message: 'Ongeldige begindatum.' }, { status: 400 });
    return NextResponse.json(await readHourTotals(decoded.uid, startDate, today));
  } catch {
    return NextResponse.json({ ok: false, message: 'Uren konden niet worden geladen.' }, { status: 500 });
  }
}
