import {unstable_cache} from 'next/cache';
import {createHash} from 'node:crypto';
import {initFirebaseAdmin} from '@/firebase/admin';
import {readWinstMetrics} from '@/lib/winst-server';
import {readHourTotals} from '@/lib/hours-server';
import {reportOverlapFraction} from '@/lib/kosten-report-period';
import {invoices} from '@/lib/vision/finance-server';
import {loadWorkspace} from '@/lib/vision/storage';
import {scenarioSchema} from '@/lib/finance/schema';
import {planningMetrics} from '@/lib/finance/planner';
import {readWidgetBank,type WidgetBank} from './bank';
import {dayNL} from './savings';
import {preferences} from './devices';

export const settingsPath='/personal-finance/widgets';
const fmt=(n:number|null|undefined)=>n==null?'Niet beschikbaar':n.toLocaleString('nl-NL',{style:'currency',currency:'EUR'});
const total=(xs:(number|null)[])=>xs.length&&xs.every((x):x is number=>x!==null)?xs.reduce((a,x)=>a+x,0):null;
const oldest=(xs:(string|null|undefined)[])=>xs.length&&xs.every(Boolean)?xs.map(x=>x!).sort()[0]:undefined;
export interface Metric {id:string;title:string;value:string;detail:string;path:string;financial:boolean;progress?:number;trend?:number[];asOf?:string;sourceError?:boolean}
export async function buildSnapshot(uid:string,bankInput?:Promise<WidgetBank>,fresh=false){
  const now=new Date(),today=dayNL(now),month=today.slice(0,7)+'-01';
  const db=initFirebaseAdmin().firestore,prefs=(await preferences(uid).get()).data()??{};
  const items:Metric[]=[];
  const add=(id:string,title:string,value:string,detail:string,path:string,financial=false,extra:Partial<Metric>={})=>{items.push({id,title,value,detail,path,financial,...extra})};
  const metrics=()=>readWinstMetrics(uid,{periodType:'month',periodRange:3,dashboardSelectionOnly:true});
  const result=await Promise.allSettled([
    bankInput??readWidgetBank(uid),invoices(uid,month),fresh?metrics():unstable_cache(metrics,['widget-winst-v1',uid,today],{revalidate:900})(),
    readHourTotals(uid,month,today),readHourTotals(uid,today,today),
    db.collection('planning_entries').where('userId','==',uid).select('planningType','status','startDate','title','clientName','isGoogleCalendarHistory','quoteId').get(),
    loadWorkspace(uid),prefs.scenario?db.collection('users').doc(uid).collection('finance_simulations').doc(prefs.scenario).get():null
  ]);
  const value=<T,>(r:PromiseSettledResult<T>)=>r.status==='fulfilled'?r.value:null;
  const b=value(result[0]),i=value(result[1]),wm=value(result[2]),vision=value(result[6])?.document;
  if(result.slice(0,7).every(x=>x.status==='rejected'))throw Error('Bronnen tijdelijk niet bereikbaar');
  const saved=b?.savings.filter(s=>!s.archived)??[],owned=new Set(b?.savings.map(s=>s.iban));
  const roles=vision?.manual.roles??{};
  const direct=b?.direct.filter(a=>a.savings&&!owned.has(a.iban)&&(roles[a.key]??a.role)==='zakelijk')??[];
  const checking=b?.direct.filter(a=>!a.savings&&!owned.has(a.iban)&&(prefs.checking?.length?prefs.checking.includes(a.key):(roles[a.key]??a.role)==='zakelijk'))??[];
  const cash=total(checking.map(a=>a.amount)), savings=total([...saved.map(s=>s.cents/100),...direct.map(a=>a.amount)]);
  const source=saved.some(s=>s.source==='Berekend')?(direct.length||saved.some(s=>s.source==='Bank')?'Bank + berekend':'Berekend'):'Bank';
  const warning=[...new Set(saved.map(s=>s.warning).filter(Boolean))].join(' · ');
  const at=oldest([...saved.map(s=>s.lastSync),...direct.map(a=>a.at)]);
  add('savings','Zakelijk spaarsaldo',fmt(savings),savings===null?'Controleer de spaarrekeningen':[source,warning].filter(Boolean).join(' · '),settingsPath,true,{asOf:at,trend:saved.length===1&&!direct.length&&saved[0].source==='Berekend'?saved[0].trend:undefined});
  for(const s of saved)add('saving-'+createHash('sha256').update(s.iban).digest('hex').slice(0,20),s.name,fmt(s.cents/100),[s.source,s.warning].filter(Boolean).join(' · '),settingsPath,true,{asOf:s.lastSync??undefined,trend:s.source==='Berekend'?s.trend:undefined});
  add('checking','Zakelijke betaalrekening',fmt(cash),checking.length?'Bank · '+checking.map(a=>a.name).join(', '):'Kies een betaalrekening','/bank-overzicht',true,{asOf:oldest(checking.map(a=>a.at))});
  add('available','Totaal beschikbaar',fmt(cash!==null&&savings!==null?cash+savings:null),['Zakelijk betalen + sparen',warning].filter(Boolean).join(' · '),settingsPath,true,{asOf:oldest([at,...checking.map(a=>a.at)])});
  add('revenue','Omzet deze maand',fmt(i?.revenue),'Gefactureerd excl. btw','/facturen',true);
  add('dayRevenue','Dagomzet',fmt(i?.dayRevenue),'Vandaag gefactureerd excl. btw','/facturen',true);
  const point=wm?.trend.find(p=>p.key===today.slice(0,7));
  add('profit','Nettowinst deze maand',fmt(point?.netProfitQuoteBasis),'Projecten gestart deze maand · offertebasis excl. btw','/dashboard',true,{trend:wm?.trend.map(p=>p.netProfitQuoteBasis)});
  add('forecast','Verwachte winst',fmt(wm?wm.projectPerformances.reduce((a,p)=>a+p.projectedProfitAfterLaborMarginVat,0):null),'Dashboard · '+(wm?.periodLabel??''),'/dashboard',true);
  const open=i?(i.open.length?total(i.open.map(x=>x.amount)):0):null;
  add('invoices','Openstaande facturen',i?String(i.open.length):'Niet beschikbaar',fmt(open),'/facturen',true);
  const due=i?.open.filter(x=>x.due<=today.slice(0,7)+'-31');
  add('receipts','Verwachte inkomsten',fmt(i&&due&&i.open.every(x=>x.due)?(due.length?total(due.map(x=>x.amount)):0):null),'Te ontvangen t/m deze maand · incl. btw','/facturen',true);
  const clamp=(v:number)=>Math.max(0,Math.min(1,v));
  add('goal','Spaardoel',prefs.goal>0?fmt(savings):'Spaardoel instellen',prefs.goal>0?'Doel '+fmt(prefs.goal/100):'',settingsPath,true,{progress:savings!==null&&prefs.goal>0?clamp(savings*100/prefs.goal):undefined,asOf:at});
  const scenario=value(result[7]),plan=scenario?.exists?scenarioSchema.safeParse(scenario.get('data')):null;
  const fi=plan?.success?planningMetrics(plan.data):null,ratio=fi&&fi.rest.total>0?fi.passive/fi.rest.total:null;
  add('freedom','Financiële onafhankelijkheid',ratio===null?'Kies een scenario':Math.round(ratio*100)+'%','Passief inkomen / maandlasten','/personal-finance/investeringen',true,{progress:ratio===null?undefined:clamp(ratio)});
  for(const [id,title,h,start] of [['hoursToday','Uren vandaag',value(result[4]),today],['hoursMonth','Uren deze maand',value(result[3]),month]] as const){
    const minutes=h?Math.round(h.all.workMinutes+(h.all.driveMinutes??0)+(h.all.supplierMinutes??0)+h.all.unsplitMinutes+h.adjustments.reduce((n,x)=>n+Number(x.minutes)*reportOverlapFraction(String(x.start_date),String(x.end_date),start,today),0)):null;
    add(id,title,minutes===null?'Niet beschikbaar':Math.floor(minutes/60)+'u '+Math.abs(minutes%60)+'m','Urenregistratie','/urenregistratie');
  }
  const dateTime=(v:any):number=>v?.toDate?.().getTime()??Date.parse(v??'');
  const entries=value(result[5])?.docs.map(d=>d.data()).filter(p=>!p.isGoogleCalendarHistory&&!['cancelled','completed','afgerond','pending'].includes(p.status)&&dateTime(p.startDate)>=+now).sort((a,b)=>dateTime(a.startDate)-dateTime(b.startDate));
  for(const [id,title,meeting] of [['job','Eerstvolgende klus',false],['meeting','Eerstvolgende afspraak',true]] as const){
    const p=entries?.find(x=>meeting?x.planningType==='werkbespreking':x.planningType==='job'||(!x.planningType&&x.quoteId));
    add(id,title,p?String(p.title||p.clientName||title):entries?'Geen gepland':'Niet beschikbaar',p?new Date(dateTime(p.startDate)).toLocaleString('nl-NL',{timeZone:'Europe/Amsterdam',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}):'','/planning');
  }
  const goals=vision?.goals.filter(x=>x.status==='actief'||x.status==='gepland'),tasks=goals?.filter(x=>x.next.trim()&&x.end===today);
  add('tasks','Taken vandaag',tasks?.[0]?.next??(tasks?'Geen taken':'Niet beschikbaar'),tasks?.slice(1,4).map(x=>x.next).join(' · ')||'Vision · volgende acties met einddatum vandaag','/vision');
  add('goals','Persoonlijke doelen',goals?.[0]?.title??(goals?'Geen doelen':'Niet beschikbaar'),goals?.slice(1,4).map(x=>x.title).join(' · ')||'Vision','/vision',false,{progress:goals?.length?goals[0].progress/100:undefined});
  add('countdown','Aftellen',prefs.date?String(Math.ceil((Date.parse(prefs.date)-Date.parse(today))/86400000))+' dagen':'Kies een datum',prefs.date||'',settingsPath);
  const mealDoc=await db.collection('users').doc(uid).collection('voeding').doc(today).get().catch(()=>null);
  const meals=mealDoc?.get('meals'),store=mealDoc?.get('store');
  const hasMeals=Array.isArray(meals)&&meals.length>0&&meals.every(x=>typeof x==='string');
  add('nutrition','Voeding vandaag',hasMeals?String(store||'Dagplanning'):'Geen dagplanning',hasMeals?meals.map((x:string,i:number)=>(['Ontbijt','Lunch','Avondeten','Tussendoor'][i]??'Maaltijd')+' · '+x).join(' / '):'Geen opgeslagen plan voor vandaag',hasMeals?'/personal-finance/voeding':settingsPath);
  const sources=[['savings','checking','available','goal'],['revenue','dayRevenue','invoices','receipts'],['profit','forecast'],['hoursMonth'],['hoursToday'],['job','meeting'],['goals','tasks'],['freedom']];
  for(const [index,ids] of sources.entries())if(result[index].status==='rejected')for(const metric of items)if(ids.includes(metric.id))metric.sourceError=true;
  return {generatedAt:new Date().toISOString(),defaultMetric:prefs.defaultMetric||'savings',hideAmounts:!!prefs.hideAmounts,items};
}
export function forDevice(s:Awaited<ReturnType<typeof buildSnapshot>>){
  return {...s,items:s.items.map(m=>s.hideAmounts&&m.financial?{id:m.id,title:m.title,path:m.path,financial:true,value:'••••',detail:'Bedragen verborgen'}:m)};
}