import { NextResponse } from 'next/server';
import { initFirebaseAdmin } from '@/firebase/admin';
import { parseFilters, readWinstMetrics } from '@/lib/winst-server';
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export async function POST(req: Request) {
  try {
    const authHeader = req.headers.get('authorization') || '';
    const tokenMatch = authHeader.match(/^Bearer\s+(.+)$/i);
    if (!tokenMatch) {
      return NextResponse.json({ ok: false, message: 'Unauthorized' }, { status: 401 });
    }

    const { auth } = initFirebaseAdmin();
    const decoded = await auth.verifyIdToken(tokenMatch[1].trim());
    const uid = decoded.uid;
    if (!uid) {
      return NextResponse.json({ ok: false, message: 'Unauthorized' }, { status: 401 });
    }

    const filters = parseFilters(await req.json().catch(() => ({})));

    const metrics = await readWinstMetrics(uid, filters);
    return NextResponse.json({ ok: true, data: metrics });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Onbekende fout';
    return NextResponse.json({ ok: false, message }, { status: 500 });
  }
}
