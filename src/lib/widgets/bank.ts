import {supabaseAdmin as db} from '@/lib/supabase-admin';
import {deriveBankUserId} from '@/lib/bank-user-id';
import {loadKnabTransactionHistory,type FinanceBankTransaction} from '@/lib/finance-bank-ledger';
import {accounts} from '@/lib/vision/finance-server';
import {calculateSavings,dayNL,normalizeIban,type Booking,type SavingsAccount,type Entry,type Review} from './savings';

function booking(source:string,t:FinanceBankTransaction):Booking {
  const raw=(t.raw??{}) as Record<string,any>;
  const party=(t.amount<0?raw.creditor_account:raw.debtor_account)??{};
  const number=String(party.other?.identification??'').trim();
  const other=normalizeIban(String(t.counterparty_iban||party.iban||(/^\d{8}$/.test(number)?number:'')));
  const time=String(raw.booking_date_time||'');
  const at=/T.*(?:Z|[+-]\d\d:\d\d)$/.test(time)&&Number.isFinite(Date.parse(time))?new Date(time).toISOString():'';
  const ref=raw.entry_reference?'entry:'+raw.entry_reference:raw.transaction_id?'tx:'+raw.transaction_id:'row:'+t.id;
  return {source,ref,other,cents:Math.round(t.amount*100),day:t.booking_date??'',at,currency:t.currency||'',
    hint:!other&&(/spaar|eigen rekening|internal|overboeking|vroegop timmerwerken/i.test([t.description,t.counterparty_name,raw.bank_transaction_code?.code].join(' '))||!!party.other?.identification),
    label:String(t.description||t.counterparty_name||'Overboeking').slice(0,120)};
}
async function pages<T>(fn:(offset:number)=>PromiseLike<{data:unknown[]|null,error:unknown}>):Promise<T[]>{
  const rows:T[]=[];
  for(let offset=0;;offset+=500){
    const page=await fn(offset);if(page.error||!page.data)throw Error('Onvolledige afschriftgegevens');
    rows.push(...page.data as T[]);if(page.data.length<500)return rows;
  }
}
export async function readWidgetBank(uid:string) {
  const owner=deriveBankUserId(uid);
  const [saved,entries,reviews,direct,c]=await Promise.all([
    pages<SavingsAccount>(n=>db.from('widget_savings_accounts').select('*').eq('user_id',owner).order('iban').range(n,n+499)),
    pages<Entry>(n=>db.from('widget_savings_entries').select('*').eq('user_id',owner).order('at').order('id').range(n,n+499)),
    pages<Review>(n=>db.from('widget_transfer_reviews').select('*').eq('user_id',owner).order('source_iban').order('source_ref').range(n,n+499)),
    accounts(uid),db.from('bank_connections').select('id').eq('user_id',owner).eq('provider','enablebanking')
  ]);
  if(c.error)throw Error('Bankkoppeling niet beschikbaar');
  const linked=c.data.length?await db.from('bank_accounts').select('iban,cash_account_type').in('connection_id',c.data.map(x=>x.id)):{error:null,data:[]};
  if(linked.error)throw Error('Rekeningen niet beschikbaar');
  const sources=[...new Set((linked.data??[]).filter(x=>x.cash_account_type!=='SVGS').map(x=>normalizeIban(String(x.iban??''))).filter(x=>/^NL\d{2}KNAB\d{10}$/.test(x)&&!saved.some(s=>s.iban===x)))];
  const histories=saved.length?await Promise.all(sources.map(iban=>loadKnabTransactionHistory(owner,{iban}))):[];
  const bookings=histories.flatMap(h=>h.transactions.filter(t=>['BOOK','BOOKED'].includes(String((t.raw as {status?:unknown}|null)?.status??'').toUpperCase())).map(t=>booking(h.metadata.iban,t)));
  const times=histories.map(h=>h.metadata.lastSyncedAt).filter((s):s is string=>!!s).sort();
  const lastSync=times.length===histories.length?times[0]??null:null;
  const savings=saved.map(account=>{
    const ledger=calculateSavings(account,entries,bookings,reviews);
    const bank=direct.find(b=>b.iban===account.iban&&b.savings&&b.amount!=null);
    const day=dayNL(new Date(ledger.at));
    const gaps=!histories.length||histories.some(h=>h.transactions.some(t=>!(t.raw as {status?:unknown}|null)?.status)||!h.metadata.connected||!h.metadata.lastSyncedAt||!h.metadata.firstBookingDate||h.metadata.firstBookingDate>day);
    return {...account,...ledger,cents:bank?Math.round(bank.amount!*100):ledger.cents,source:bank?'Bank':'Berekend',
      lastSync:bank?.at||lastSync,warning:bank?'':[gaps?'Dekking controleren':'',ledger.pending.length?'Beoordeling nodig':''].filter(Boolean).join(' · ')};
  });
  return {direct,savings,lastSync};
}
export type WidgetBank=Awaited<ReturnType<typeof readWidgetBank>>;
