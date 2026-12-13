import { NextResponse } from 'next/server';
import { z } from 'zod';
import { initFirebaseAdmin } from '@/firebase/admin';
import { resolveUid, noStoreHeaders } from '@/lib/bank-api-auth';
import { contractorStateSchema, emptyDay, mondayOf, todayAmsterdam } from '@/lib/contractor';
import { contractorDayReviewKey, contractorEvidenceKey } from '@/lib/contractor-review';
import type { ContractorGpsDay } from '@/lib/contractor-gps';

export const runtime='nodejs';
export const dynamic='force-dynamic';
const input=z.object({date:z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(v=>{const d=new Date(v+'T12:00:00Z');return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===v&&v<=todayAmsterdam();}),rev:z.number().int().min(0),
  action:z.enum(['confirm','start']),kind:z.enum(['contractor','own','off']).optional(),time:z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/).optional(),evidenceKey:z.string().max(20000).optional()});
export async function POST(request:Request):Promise<NextResponse>{
  const uid=await resolveUid(request).catch(()=>null);
  if(!uid)return NextResponse.json({error:'Log opnieuw in.'},{status:401});
  const parsed=input.safeParse(await request.json().catch(()=>null));
  if(!parsed.success)return NextResponse.json({error:'Controleer de datum en begintijd.'},{status:400});
  const p=parsed.data;
  if(p.action==='start'&&(!p.kind||(p.kind==='contractor'&&!p.time)))return NextResponse.json({error:'Vul de begintijd in.'},{status:400});
  const {firestore}=initFirebaseAdmin();
  const ref=firestore.doc(`users/${uid}/contractor/private`);
  try {
    const result=await firestore.runTransaction(async tx=>{
      const [snap,proof]=await Promise.all([tx.get(ref),tx.get(ref.collection('gpsDays').doc(p.date))]);
      const raw=snap.data();
      if(!raw||raw.rev!==p.rev)throw new Error('De dag is intussen bijgewerkt. Ververs en controleer de nieuwste gegevens.');
      if(raw.invoiceWeeks?.[mondayOf(p.date)])throw new Error('Deze week is al gefactureerd.');
      const data=contractorStateSchema.parse(raw.data);
      let day=data.days.find(d=>d.date===p.date)||emptyDay(p.date);
      const evidence=contractorEvidenceKey(proof.data() as ContractorGpsDay|undefined);
      if(p.action==='confirm'){
        if(evidence!==p.evidenceKey)throw new Error('Er is een nieuw GPS-voorstel. Ververs de dag en controleer dit eerst.');
        day={...day,reviewedAt:new Date().toISOString(),reviewedDayKey:contractorDayReviewKey(day,data.profile),reviewedGpsKey:evidence,gpsManual:true,kmManual:true};
      } else {
        day={...day,startKind:p.kind,startTime:p.time||'',startAnsweredAt:new Date().toISOString()};
        if(p.kind==='off') {
          day={...day,start:'',end:'',hours:0,breakMinutes:0,projectIds:[],kmOut:0,kmDay:0,kmBack:0,gpsManual:true,kmManual:true};
          delete day.projectHours;
        }
        // Een startantwoord wijzigt geen eerder gecorrigeerde of bevestigde uren.
      }
      data.days=[...data.days.filter(d=>d.date!==p.date),day].sort((a,b)=>a.date.localeCompare(b.date));
      const validated=contractorStateSchema.parse(data);
      tx.update(ref,{data:validated,rev:raw.rev+1});
      return {data:validated,rev:raw.rev+1,invoiceWeeks:raw.invoiceWeeks||{}};
    });
    return NextResponse.json(result,{headers:noStoreHeaders()});
  }catch(error){return NextResponse.json({error:error instanceof Error?error.message:'Opslaan mislukt.'},{status:409,headers:noStoreHeaders()});}
}
