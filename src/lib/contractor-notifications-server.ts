import { initFirebaseAdmin } from '../firebase/admin';
import { deliverAppMessage } from './push-inbox';
import { contractorNotificationSlot, contractorDayConfirmed } from './contractor-review';
import { contractorStateSchema, emptyDay, todayAmsterdam, dayKm, mondayOf } from './contractor';
import type { ContractorGpsDay } from './contractor-gps';

export async function sendContractorDayCheck(uid:string):Promise<number>{
  const slot=contractorNotificationSlot(new Date());
  if(!slot)return 0;
  const {firestore}=initFirebaseAdmin(), date=todayAmsterdam();
  const ref=firestore.doc(`users/${uid}/contractor/private`);
  const [snapshot,observation]=await Promise.all([ref.get(),ref.collection('gpsDays').doc(date).get()]);
  const raw=snapshot.data();
  if(!raw?.data||raw.invoiceWeeks?.[mondayOf(date)])return 0;
  const data=contractorStateSchema.parse(raw.data);
  const day=data.days.find(d=>d.date===date)||emptyDay(date);
  const gps=observation.data() as ContractorGpsDay|undefined;
  if(slot==='start'&&(day.startAnsweredAt||(gps?.suggestion&&!gps.suggestion.outboundStartUncertain)))return 0;
  if(slot==='review'&&(contractorDayConfirmed(day,data.profile,gps)||(day.startKind==='off'&&!day.hours&&!gps?.suggestion)))return 0;
  const format=(n:number)=>new Intl.NumberFormat('nl-NL',{maximumFractionDigits:2}).format(n);
  const result=await deliverAppMessage(uid,{
    eventId:`contractor-${date}-${slot}`,
    title:slot==='start'?'Ben je begonnen met werken?':'Klopt je werkdag?',
    body:slot==='start'?'Controleer je begintijd. Werk je eerst voor een eigen klant? Geef dat hier aan.':
      day.hours?`${day.start}–${day.end} · ${format(day.hours)} uur · ${format(dayKm(day))} km · € ${format(dayKm(day)*data.profile.kmRate)} km-vergoeding. Controleer pauze en eigen klanten. Klopt alles? Bevestig de dag.`:
      'Nog geen aannemersuren herkend. Heb je vandaag gewerkt? Controleer je dag.',
    url:`/aannemer?date=${date}&check=${slot}`,
  },true);
  return result.accepted;
}
