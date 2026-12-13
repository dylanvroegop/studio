import { NextResponse } from 'next/server';
import { initFirebaseAdmin } from '@/firebase/admin';
import { resolveBankIdentity, noStoreHeaders } from '@/lib/bank-api-auth';
import { ensureDemoTrialActiveByUid } from '@/lib/demo-trial-server';
import { calculateQuoteTotals } from '@/lib/quote-calculations';
import { loadKnabTransactionHistory } from '@/lib/finance-bank-ledger';
import { splitVat, money, known, validDate, type InvoiceRecord } from '@/lib/financial-dashboard.mjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 120;

const issuedStatuses = new Set(['verzonden','gedeeltelijk_betaald','betaald']);
const record = (value:unknown):Record<string,unknown> => value && typeof value === 'object' ? value as Record<string,unknown> : {};
function dateOnly(value:unknown):string|null {
  if(typeof value==='string' && validDate(value.slice(0,10))) return value.slice(0,10);
  if(value instanceof Date && Number.isFinite(value.getTime())) return new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Amsterdam'}).format(value);
  if(value && typeof (value as {toDate?:unknown}).toDate==='function') return dateOnly((value as {toDate:()=>Date}).toDate());
  return null;
}
function invoiceAmounts(data:Record<string,unknown>):{gross:number|null;net:number|null;vat:number|null;rate:0|9|21|null} {
  const snapshot=record(data.totalsSnapshot);
  const gross=known(snapshot.totaalInclBtw)?money(snapshot.totaalInclBtw):null;
  const empty={gross,net:null,vat:null,rate:null};
  if(gross===null || gross<0) return empty;
  if(known(snapshot.totaalExclBtw) && known(snapshot.btw) && snapshot.btw>=0 && snapshot.totaalExclBtw>=0 && money(snapshot.totaalExclBtw+snapshot.btw)===gross) {
    return {gross,net:money(snapshot.totaalExclBtw),vat:money(snapshot.btw),rate:snapshot.btw===0?0:null};
  }
  const calculation=record(data.calculationSnapshot);
  const settings=record(calculation.instellingen);
  const adjustments=record(data.financialAdjustments);
  const extra=Array.isArray(data.extraWork)&&data.extraWork.length>0;
  const supplementary=Boolean(record(data.combinedContext).meerwerkbonId);
  // Een bevroren, uniforme btw-regeling is per factuur bewijs; geen deling van banktotalen.
  const rate=settings.btwTarief;
  if(!extra && !supplementary && !adjustments.handmatigEindbedrag
    && settings.btwMode==='normaal' && settings.arbeidZonderBtw!==true
    && (settings.arbeidBtwLaagUren===0 || settings.arbeidBtwLaagUren===undefined)
    && (rate===0||rate===9||rate===21)
    && !(known(adjustments.voorschotAftrekInclBtw)&&adjustments.voorschotAftrekInclBtw>0)) {
    const split=splitVat(gross,rate)!;
    return {gross,net:split.net,vat:split.vat,rate};
  }
  // Gemengde btw uitsluitend als de bevroren calculatie exact hetzelfde factuurbedrag bewijst.
  if(!extra && !supplementary && !adjustments.handmatigEindbedrag && known(settings.btwTarief)
    && known(settings.uurTariefExclBtw) && Object.keys(record(settings.extras)).length && known(calculation.urenPerDag)) {
    try {
      const t=calculateQuoteTotals(calculation,settings as Parameters<typeof calculateQuoteTotals>[1],calculation.urenPerDag);
      if(money(t.totaalInclBtw)===gross && money(t.totaalExclBtw+t.btw)===gross)
        return {gross,net:money(t.totaalExclBtw),vat:money(t.btw),rate:t.btw===0?0:null};
    } catch { /* Niet onderbouwd: blijft onbekend. */ }
  }
  return empty;
}

export async function GET(request:Request) {
  try {
    const identity=await resolveBankIdentity(request);
    const blocked=await ensureDemoTrialActiveByUid(identity.firebaseUid);
    if(blocked) return blocked;
    const {firestore}=initFirebaseAdmin();
    const iban=new URL(request.url).searchParams.get('iban')||'';
    const [invoiceResult,bankResult]=await Promise.allSettled([
      (async()=>{
        const snapshot=await firestore.collection('invoices').where('userId','==',identity.firebaseUid).get();
        const docs=snapshot.docs.filter(d=>issuedStatuses.has(String(d.data().status)));
        const output:InvoiceRecord[]=[];
        // Beperk gelijktijdige Firestore-reads en stuur geen klantgegevens naar het dashboard.
        for(let i=0;i<docs.length;i+=15){
          const batch=await Promise.all(docs.slice(i,i+15).map(async doc=>{
            const data=doc.data();
            const amounts=invoiceAmounts(data);
            const summary=record(data.paymentSummary);
            const paid=known(summary.paidAmount)?money(summary.paidAmount):null;
            const open=known(summary.openAmount)&&summary.openAmount>=0?money(summary.openAmount):null;
            const paymentSnapshot=await doc.ref.collection('payments').get();
            const payments=paymentSnapshot.docs.map(p=>{
              const row=p.data();
              const amount=known(row.amount)&&row.amount>=0?money(row.amount):null;
              let vat:number|null=null;
              if(amount!==null && amounts.rate!==null) vat=splitVat(amount,amounts.rate)?.vat??null;
              else if(amount!==null && amount===amounts.gross) vat=amounts.vat;
              return {date:dateOnly(row.date),amount,vat};
            });
            const paymentsComplete=paid!==null&&payments.every(p=>p.amount!==null&&p.date!==null)
              && money(payments.reduce((sum,p)=>sum+(p.amount??0),0))===paid;
            const output:InvoiceRecord={id:doc.id,issued:true,date:dateOnly(data.issueDate),gross:amounts.gross,net:amounts.net,vat:amounts.vat,open,paymentsComplete,payments};
            return output;
          }));
          output.push(...batch);
        }
        return output;
      })(),
      loadKnabTransactionHistory(identity.bankUserId,{iban}).then(history=>{
        const months:Record<string,number>={};
        const dates:Record<string,number>={};
        let incomplete=false;
        for(const row of history.transactions){
          const date=row.booking_date;
          if(!validDate(date)||!known(row.amount)||(row.currency&&row.currency!=='EUR')){incomplete=true;continue;}
          dates[date]=money((dates[date]||0)+row.amount);
          const month=date.slice(0,7);months[month]=money((months[month]||0)+row.amount);
        }
        return {months,dates,incomplete,firstDate:history.transactions.map(row=>row.booking_date).filter((date):date is string=>validDate(date)).sort()[0]??null};
      }),
    ]);
    return NextResponse.json({ok:true,invoices:invoiceResult.status==='fulfilled'?invoiceResult.value:null,bank:bankResult.status==='fulfilled'?bankResult.value:null},
      {headers:noStoreHeaders()});
  }catch{
    return NextResponse.json({ok:false,message:'Financiële bronnen konden niet worden geladen.'},{status:401,headers:noStoreHeaders()});
  }
}
