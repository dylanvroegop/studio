import { createHash } from 'node:crypto';
import { resolveQuoteProjectAddress } from './maps';
import { gpsClientNameFromInfo, isExcludedGpsClientName } from './gps-excluded-clients';
import { geocodeContractorAddress } from './contractor-geocode';
// time_entries bewaart lokale tijden als HH:mm of HH:mm:ss.
// De UTC-offset om middernacht kan afwijken van die tijdens het bezoek.
const localClock = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Amsterdam', hourCycle: 'h23', hour: '2-digit', minute: '2-digit', second: '2-digit',
});
export function amsterdamVisitTime(date: string, clock: string): string {
  const full = clock.length === 5 ? clock + ':00' : clock;
  for (const offset of ['+02:00', '+01:00']) {
    const instant = new Date(date + 'T' + full + offset);
    if (Number.isFinite(instant.getTime()) && localClock.format(instant) === full) return instant.toISOString();
  }
  throw new Error('Controleer de lokale tijd van het klantbezoek.');
}
import type { GpsSite } from './gps-work-sessions';
import type { OwnClientVisit } from './contractor-gps';
import { supabaseAdmin } from './supabase-admin';

export async function loadContractorOwnContext(db: FirebaseFirestore.Firestore, uid: string, from: string, to: string) {
  const [quotes, cache] = await Promise.all([
    db.collection('quotes').where('userId','==',uid).get(), db.doc(`users/${uid}/contractor/ownLocations`).get(),
  ]);
  const candidates = quotes.docs.map(doc => {
    const data=doc.data(); const address=resolveQuoteProjectAddress(data);
    const name=gpsClientNameFromInfo(data.klantinformatie);
    return {id:doc.id,address,name,archived:data.archived,number:Number(data.offerteNummer)||0};
  }).filter(q=>!q.archived&&q.address&&!isExcludedGpsClientName(q.name)).sort((a,b)=>b.number-a.number);
  const addresses=[...new Set(candidates.map(q=>q.address))];
  const locations: Record<string,{lat:number;lng:number}> = cache.data()?.locations || {};
  const failures: Record<string,number> = cache.data()?.failures || {};
  const missing=addresses.filter(a=>!locations[a]&&(!failures[a]||Date.now()-failures[a]>86400_000));
  await Promise.all(missing.slice(0,8).map(async address=>{
    try { locations[address]=(await geocodeContractorAddress(address)).coords; delete failures[address]; }
    catch { failures[address]=Date.now(); }
  }));
  if(missing.length) await db.doc(`users/${uid}/contractor/ownLocations`).set({locations,failures},{merge:true});
  const sites: GpsSite[]=addresses.filter(a=>locations[a]).map(address=>({key:'own:'+address,address,latitude:locations[address].lat,longitude:locations[address].lng,
    quotes:candidates.filter(q=>q.address===address).map(q=>({id:q.id,clientName:q.name,quoteNumber:String(q.number),projectTitle:''}))}));
  const visits: Record<string,OwnClientVisit[]>={};
  const names=new Map(candidates.map(q=>[q.id,q.name]));
  for(const table of ['gps_work_sessions','time_entries'] as const){
    for(let offset=0;offset<10000;offset+=500){
      const columns=table==='gps_work_sessions'?'id,work_date,start_at,end_at,address_label,status,quote_id,candidate_quotes':'id,work_date,start_time,end_time,quote_id,worked_hours';
      const result=await supabaseAdmin.from(table).select(columns).eq('user_id',uid).gte('work_date',from).lte('work_date',to).order('id').range(offset,offset+499);
      if(result.error)throw new Error('Eigen klanturen konden niet worden gecontroleerd; eerdere aannemersuren blijven behouden.');
      const rows=result.data as unknown as Array<{status?:string;work_date:string;start_at?:string;end_at?:string;address_label?:string;quote_id?:string;candidate_quotes?:Array<{clientName?:string}>;worked_hours?:number;start_time?:string;end_time?:string}>;
      for(const row of rows){
        if(['dismissed','rejected','ignored'].includes(row.status || ''))continue;
        const date=String(row.work_date), name=names.get(String(row.quote_id))||row.candidate_quotes?.[0]?.clientName||row.address_label||'Eigen klant';
        let startAt=row.start_at || '',endAt=row.end_at || '';
        if(table==='time_entries'){
          if(!row.quote_id||!(Number(row.worked_hours)>0)||!/^\d{2}:\d{2}(?::\d{2})?$/.test(row.start_time || '')||!/^\d{2}:\d{2}(?::\d{2})?$/.test(row.end_time || ''))continue;
          startAt=amsterdamVisitTime(date,row.start_time!);
          endAt=amsterdamVisitTime(date,row.end_time!);
        }
        if(!Number.isFinite(Date.parse(startAt))||!Number.isFinite(Date.parse(endAt))||Date.parse(endAt)<=Date.parse(startAt))continue;
        (visits[date] ||= []).push({name,startAt:new Date(startAt).toISOString(),endAt:new Date(endAt).toISOString()});
      }
      if(rows.length<500)break;
      if(offset===9500)throw new Error('Te veel eigen klantregistraties; controleer de periode.');
    }
  }
  for(const day of Object.values(visits))day.sort((a,b)=>a.startAt.localeCompare(b.startAt)||a.name.localeCompare(b.name));
  return {sites,visits,pending:missing.length>8,warnings:addresses.some(a=>!locations[a])?['Nog niet alle eigen klantadressen zijn herkend; controleer gemengde werkdagen.']:[],
    signature:createHash('sha256').update(JSON.stringify([sites,visits])).digest('hex')};
}
