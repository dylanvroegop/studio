import { GpsSyncError } from '@/lib/traccar-client-server';
import { z } from 'zod';
import { NextResponse } from 'next/server';
import { initFirebaseAdmin } from '@/firebase/admin';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { syncContractorGps } from '@/lib/contractor-gps-server';
import { sendContractorDayCheck } from '@/lib/contractor-notifications-server';

// Gebruik dezelfde Europese netwerkroute voor de GPS-controle en urenimport.
export const preferredRegion = 'fra1';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export const maxDuration=120;
export async function POST(request:Request):Promise<NextResponse>{
  const token=request.headers.get('authorization')?.match(/^Bearer ([0-9a-f]{64})$/)?.[1];
  const headers={'Cache-Control':'no-store'};
  if(!token)return NextResponse.json({error:'Geen toegang.'},{status:401,headers});
  const authorization=await supabaseAdmin.rpc('authorize_contractor_workday',{provided_token:token});
  if(authorization.error)return NextResponse.json({error:'Planning niet bereikbaar.'},{status:503,headers});
  if(authorization.data!==true)return NextResponse.json({error:'Geen toegang.'},{status:401,headers});
  const uid=process.env.CALVORA_USER_ID?.trim();
  if(!uid)return NextResponse.json({error:'Eigenaar ontbreekt.'},{status:503,headers});
  const {firestore}=initFirebaseAdmin();
  const status=firestore.doc(`users/${uid}/contractor/worker`);
  await status.set({heartbeatAt:Date.now(),state:'running'},{merge:true});
  let syncError: string | null = null;
  try { await syncContractorGps(firestore,uid); }
  catch (error) {
    syncError = error instanceof GpsSyncError ? error.reason :
      error instanceof z.ZodError ? 'invalid_state' : 'sync_failed';
    console.error('[aannemer/monitor]', syncError);
  }
  // Een GPS-storing mag de controlevraag over ontbrekende uren niet blokkeren.
  try {
    const sent=await sendContractorDayCheck(uid);
    await status.set({state:syncError?'gps_error':'idle',lastCompletedAt:Date.now(),syncError,sent},{merge:true});
    return NextResponse.json({ok:!syncError,sent,...(syncError ? {reason:syncError} : {})},{status:syncError?503:200,headers});
  }catch{
    await status.set({state:'error',lastErrorAt:Date.now()},{merge:true});
    return NextResponse.json({error:'Dagcontrole mislukt.'},{status:503,headers});
  }
}
