import { NextResponse } from 'next/server';
import { initFirebaseAdmin } from '@/firebase/admin';
import { z } from 'zod';
import { scenarioSchema } from '@/lib/finance/schema';

async function ownerPlans(request: Request) {
  const token = request.headers
    .get('authorization')
    ?.match(/^Bearer (.+)$/)?.[1];
  if (!token) return null;
  const { auth, firestore } = initFirebaseAdmin();
  const owner = await auth.verifyIdToken(token).catch(() => null);
  return owner
    ? firestore
        .collection('users')
        .doc(owner.uid)
        .collection('finance_simulations')
    : null;
}
export async function GET(request: Request) {
  const plans = await ownerPlans(request);
  if (!plans) return NextResponse.json({}, { status: 401 });
  const snapshot = await plans.get();
  return NextResponse.json(
    snapshot.docs.map((d) => ({ id: d.id, ...d.data() })),
    { headers: { 'Cache-Control': 'private, no-store' } },
  );
}
export async function PUT(request: Request) {
  const plans = await ownerPlans(request);
  if (!plans) return NextResponse.json({}, { status: 401 });
  const body = z
    .object({
      id: z.string().uuid(),
      rev: z.number().int().nonnegative(),
      data: scenarioSchema,
    })
    .safeParse(await request.json().catch(() => null));
  if (!body.success)
    return NextResponse.json(
      { error: 'Controleer de invoer en datums.' },
      { status: 400 },
    );
  const { id, rev, data } = body.data,
    ref = plans.doc(id);
  const ok = await ref.firestore.runTransaction(async (tx) => {
    const current = await tx.get(ref);
    if ((current.data()?.rev ?? 0) !== rev) return false;
    tx.set(ref, { rev: rev + 1, data });
    return true;
  });
  return NextResponse.json(
    ok
      ? { rev: rev + 1 }
      : {
          error:
            'Dit scenario is elders gewijzigd. Dupliceer om je versie te bewaren.',
        },
    { status: ok ? 200 : 409 },
  );
}
