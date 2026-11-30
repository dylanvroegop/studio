import {z} from 'zod';
import {initFirebaseAdmin} from '@/firebase/admin';
import {supabaseAdmin as db} from '@/lib/supabase-admin';
import {deriveBankUserId} from '@/lib/bank-user-id';
import {preferences,createPairCode,revoke,listDevices,WidgetError} from './devices';
import {readWidgetBank} from './bank';
import {buildSnapshot} from './snapshot';
import {validSavingsNumber,normalizeIban} from './savings';
const iban=z.string().transform(normalizeIban).refine(validSavingsNumber),name=z.string().trim().min(1).max(80);
const cents=z.number().int().min(-1e12).max(1e12),at=z.string().datetime().refine(v=>Date.parse(v)<=Date.now());
const schema=z.discriminatedUnion('action',[
 z.object({action:z.literal('pair')}),z.object({action:z.literal('revoke'),id:z.string().regex(/^[a-f0-9]{64}$/)}),
 z.object({action:z.literal('opening'),iban,id:z.string().uuid(),revision:z.string().uuid(),at,cents}),
 z.object({action:z.literal('add'),iban,name,cents,at}),z.object({action:z.literal('account'),iban,name,archived:z.boolean()}),
 z.object({action:z.literal('entry'),iban,id:z.string().uuid(),kind:z.enum(['afstemming','rente','correctie']),cents,at,note:z.string().max(200)}),
 z.object({action:z.literal('review'),iban,source:z.string().max(34),ref:z.string().min(1).max(600),decision:z.enum(['include','opening','ignore']),epoch:z.string().max(40)}),
 z.object({action:z.literal('settings'),goal:cents.nonnegative(),date:z.union([z.string().date(),z.literal('')]),hideAmounts:z.boolean(),defaultMetric:z.string().min(1).max(80),scenario:z.union([z.string().uuid(),z.literal('')]),checking:z.array(z.string().regex(/^[a-f0-9]{24}$/)).max(100)})
]);
export async function management(uid:string,fresh:boolean){
 const bank=readWidgetBank(uid),fs=initFirebaseAdmin().firestore;
 const [b,snapshot,p,devices,plans]=await Promise.all([bank.catch(()=>null),buildSnapshot(uid,bank,fresh),preferences(uid).get(),listDevices(uid),fs.collection('users').doc(uid).collection('finance_simulations').select('data.name').get()]);
 return {bank:b??{direct:[],savings:[],lastSync:null},bankUnavailable:!b,snapshot,prefs:p.data()??{},devices,plans:plans.docs.map(x=>({id:x.id,name:x.get('data.name')||'Scenario'}))};
}
export async function change(uid:string,input:unknown){
 const v=schema.safeParse(input);if(!v.success)throw new WidgetError(400,'Controleer het Knab-rekeningnummer, bedrag en datum.');
 const a=v.data,owner=deriveBankUserId(uid);
 if(a.action==='pair')return createPairCode(uid);
 if(a.action==='revoke'){await revoke(uid,a.id);return {}}
 if(a.action==='settings'){const {action,...prefs}=a;await preferences(uid).set(prefs,{merge:true});return {}}
 let result;
 if(a.action==='opening'){
   const rpc=await db.rpc('widget_correct_opening',{owner_id:owner,account_number:a.iban,expected_revision:a.revision,request_id:a.id,new_cents:a.cents,new_time:a.at});
   if(rpc.error)throw new WidgetError(503,'Beginsaldo kon niet worden gecorrigeerd.');
   if(!rpc.data)throw new WidgetError(409,'Het beginsaldo is elders gewijzigd. Ververs de gegevens.');
   return {};
 }
 if(a.action==='add'){
   const bank=await readWidgetBank(uid);
   if(bank.direct.some(x=>x.iban===a.iban&&!x.savings))throw new WidgetError(409,'Dit IBAN is een gekoppelde betaalrekening.');
   result=await db.from('widget_savings_accounts').insert({user_id:owner,iban:a.iban,name:a.name,opening_at:a.at,opening_cents:a.cents});
 }else if(a.action==='account'){
   result=await db.from('widget_savings_accounts').update({name:a.name,archived:a.archived}).eq('user_id',owner).eq('iban',a.iban).select().single();
 }else if(a.action==='entry'){
   const x=await db.from('widget_savings_accounts').select('opening_at').eq('user_id',owner).eq('iban',a.iban).single();
   if(!x.data||Date.parse(a.at)<=Date.parse(String(x.data.opening_at))||(a.kind==='rente'&&a.cents<0))throw new WidgetError(400,'Controleer de peiltijd en het bedrag.');
   result=await db.from('widget_savings_entries').insert({user_id:owner,iban:a.iban,id:a.id,kind:a.kind,cents:a.cents,at:a.at,note:a.note});
   if(result.error?.code==='23505'){
     const old=await db.from('widget_savings_entries').select('*').eq('user_id',owner).eq('id',a.id).single();
     if(old.data?.iban===a.iban&&old.data.kind===a.kind&&Number(old.data.cents)===a.cents&&Date.parse(String(old.data.at))===Date.parse(a.at)&&old.data.note===a.note)return {};
   }
 }else{
   const account=(await readWidgetBank(uid)).savings.find(s=>s.iban===a.iban);
   const row=account?.pending.find(b=>b.source===a.source&&b.ref===a.ref);
   if(!row||account?.epoch!==a.epoch)throw new WidgetError(409,'Deze beoordeling is gewijzigd. Ververs het overzicht.');
   if(row.currency!=='EUR'&&a.decision==='include')throw new WidgetError(400,'Voeg het werkelijke eurobedrag als correctie toe.');
   result=await db.from('widget_transfer_reviews').insert({user_id:owner,source_iban:a.source,source_ref:a.ref,iban:a.decision==='ignore'?null:a.iban,anchor:a.epoch,include:a.decision==='include'});
   if(result.error?.code==='23505'){
     const old=await db.from('widget_transfer_reviews').select('anchor').eq('user_id',owner).eq('source_iban',a.source).eq('source_ref',a.ref).single();
     if(old.data&&old.data.anchor!==a.epoch)result=await db.from('widget_transfer_reviews').update({iban:a.decision==='ignore'?null:a.iban,anchor:a.epoch,include:a.decision==='include'}).eq('user_id',owner).eq('source_iban',a.source).eq('source_ref',a.ref).eq('anchor',String(old.data.anchor)).select().single();
   }
 }
 if(result?.error)throw new WidgetError(result.error.code==='23505'?409:503,result.error.code==='23505'?'Dit gegeven bestaat al.':'Opslaan mislukt. Probeer opnieuw.');
 return {};
}