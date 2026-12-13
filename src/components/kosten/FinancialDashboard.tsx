'use client';
import {useEffect,useMemo,useState} from 'react';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {KostenStartDate} from './KostenStartDate';
import {reportMonths,reportOverlapFraction} from '@/lib/kosten-report-period';
import {parseScenarioAmount} from '@/lib/bank-cost-scenario';
import type {BankCostFilter} from '@/lib/bank-cost-summary';
import type {ProjectCostCategory,ProjectCostRow} from '@/lib/project-costs';
import type {CashDeposit} from '@/lib/kosten-cash';
import {categories,costKeys,defaultKinds,makeScenario,simulate,summarizeExpenses,optimize,summarizeInvoices,dayCounts,monthFraction,reserve,ratio,money,sumKnown,type Scenario,type CostKey,type Rules,type ExpenseKind,type InvoiceRecord,type DashboardTime} from '@/lib/financial-dashboard.mjs';
import {BarChart,Bar,LineChart,Line,XAxis,YAxis,Tooltip,ResponsiveContainer,Legend} from 'recharts';

export interface DashboardSources {invoices:InvoiceRecord[]|null;bank:{months:Record<string,number>;dates:Record<string,number>;incomplete:boolean;firstDate:string|null}|null}
interface Props {uid:string;costs:ProjectCostRow[];privateCredits:ProjectCostRow[];cashDeposits:CashDeposit[]|null;onManageCashDeposits:()=>void;categories:Array<{value:BankCostFilter;label:string}>;loading:boolean;error:string|null;onRetryCosts:()=>void;startDate:string;onStartDateChange:(s:string)=>void;today:string;sources:DashboardSources|null;sourceError:boolean;onRetrySources:()=>void;time:{dashboard?:DashboardTime;adjustments:Array<{start_date:string;end_date:string;minutes:number;worked_days:number|null}>}|null;timeError:boolean;bankBalance:number|null}
type Settings={month:string;cash:string;taxRate:number;weekdays:number[];rules:Rules;reductions:Partial<Record<ProjectCostCategory,number|'all'>>;scenarios:Scenario[];selected:string;billable:Record<string,number>;depreciation:Record<string,number>;vatReconciled:Record<string,boolean>};
const initial=():Settings=>({month:'all',cash:'',taxRate:30,weekdays:[1,2,3,4,5,6],rules:{},reductions:{},scenarios:[makeScenario('A','Eigen klanten'),makeScenario('B','Aannemer op uurbasis'),makeScenario('C','Aangepast')],selected:'B',billable:{},depreciation:{},vatReconciled:{}});
const currency=(n:number|null|undefined)=>n==null||!Number.isFinite(n)?'Onvolledig':n.toLocaleString('nl-NL',{style:'currency',currency:'EUR'});
const number=(n:number|null|undefined)=>n==null||!Number.isFinite(n)?'Onvolledig':n.toLocaleString('nl-NL',{maximumFractionDigits:2});
const fmtPct=(n:number|null)=>n===null?'Onvolledig':number(n*100)+'%';
const panel='rounded-lg border border-border bg-card p-4 min-w-0 space-y-3';
const inputClass='h-9 w-full min-w-0';
const kindLabels:Record<ExpenseKind,string>={operational:'Operationeel',asset:'Investering / bedrijfsmiddel',private:'Privé',debt:'Aflossing',tax:'Belasting (geen btw-afdracht)',vatPayment:'Btw-afdracht',internal:'Interne overboeking',unknown:'Nog te beoordelen',nonDeductible:'Niet-aftrekbare bedrijfskosten'};
const costLabels:Record<CostKey,string>={vehicle:'Lease / auto',fuel:'Brandstof',storage:'Opslag',insurance:'Verzekeringen',phone:'Telefoon',software:'Software',accountant:'Boekhouder',tools:'Gereedschap / onderhoud',leads:'Leadkosten',materials:'Materialen',other:'Overige zakelijke kosten'};
const categoryMap:Partial<Record<ProjectCostCategory,CostKey>>={materiaal:'materials',autokosten:'vehicle',brandstof:'fuel',storage:'storage',telefoon:'phone',boekhoudkosten:'accountant',gereedschap:'tools',leadkosten:'leads',afval:'other',overig:'other',hotel:'other',huur:'other',boetes:'other',profit:'other'};
const weekdays=['Zo','Ma','Di','Wo','Do','Vr','Za'];
function Field({label,value,onChange,max,min=0,step='any'}:{label:string;value:number|null|undefined;onChange:(n:number|null)=>void;max?:number;min?:number;step?:string}){
 return <label className="block min-w-0 space-y-1 text-xs text-muted-foreground"><span>{label}</span><Input className={inputClass} type="number" min={min} max={max} step={step} value={value??''} placeholder="Onbekend" onChange={e=>{const v=e.target.valueAsNumber;onChange(Number.isFinite(v)&&v>=min&&(max===undefined||v<=max)?v:null);}}/></label>;
}
function Days({value,onChange}:{value:number[];onChange:(d:number[])=>void}){
 return <div className="flex flex-wrap gap-1">{[1,2,3,4,5,6,0].map(d=><Button key={d} type="button" size="sm" variant={value.includes(d)?'default':'outline'} aria-pressed={value.includes(d)} onClick={()=>onChange(value.includes(d)?value.filter(x=>x!==d):[...value,d])}>{weekdays[d]}</Button>)}</div>;
}
function Metrics({items}:{items:Array<[string,string,string?]>}){
 return <div className="grid grid-cols-2 gap-2 lg:grid-cols-3">{items.map(([label,value,info])=><div key={label} className="rounded-lg border border-border bg-background/40 p-3 min-w-0"><div className="text-xs text-muted-foreground break-words">{label}</div><div className="mt-1 text-base sm:text-lg font-semibold tabular-nums break-words">{value}</div>{info&&<div className="mt-1 text-xs text-muted-foreground break-words">{info}</div>}</div>)}</div>;
}
function Rows({items}:{items:Array<[string,string]>}){
 return <dl className="space-y-2 text-sm">{items.map(([label,value])=><div key={label} className="flex justify-between gap-3 border-b border-border/50 pb-2"><dt className="min-w-0 break-words text-muted-foreground">{label}</dt><dd className="shrink-0 text-right tabular-nums">{value}</dd></div>)}</dl>;
}
export function FinancialDashboard(p:Props){
 const [settings,setSettings]=useState<Settings>(initial);
 const [ready,setReady]=useState(false),[storageError,setStorageError]=useState(false);
 const [tab,setTab]=useState<'history'|'optimize'|'future'>('history');
 const key='calvora-finance-dashboard-v2:'+p.uid;
 useEffect(()=>{
   setReady(false);
   try{
     const raw=localStorage.getItem(key);const old=JSON.parse(localStorage.getItem('kosten-totalen-scenario-v1:'+p.uid)||'null');
     const base=initial();
     if(!raw&&old){base.cash=typeof old.cash==='string'?old.cash:'';base.month=typeof old.month==='string'?old.month:'all';for(const c of categories){const v=old.reductions?.[c];if(v==='all')base.reductions[c]='all';else if(typeof v==='string'){const n=parseScenarioAmount(v);if(n!==null&&n>=0)base.reductions[c]=n;}}}
     if(raw){const saved=JSON.parse(raw);setSettings({...base,...saved,scenarios:Array.isArray(saved.scenarios)&&saved.scenarios.length?saved.scenarios.map((s:Scenario)=>({...makeScenario(s.id,s.name),...s,costs:{...makeScenario(s.id,s.name).costs,...s.costs}})):base.scenarios});}
     else setSettings(base);
   }catch{setStorageError(true);}
   setReady(true);
 },[key,p.uid]);
 useEffect(()=>{if(!ready)return;try{localStorage.setItem(key,JSON.stringify(settings));setStorageError(false);}catch{setStorageError(true);}},[key,ready,settings]);
 const update=<K extends keyof Settings>(k:K,v:Settings[K])=>setSettings(s=>({...s,[k]:v}));
 const months=reportMonths(p.today,p.startDate).reverse();
 const month=settings.month==='all'||months.includes(settings.month)?settings.month:'all';
 const start=month==='all'?p.startDate:[p.startDate,month+'-01'].sort()[1];
 const end=month==='all'?p.today:[p.today,new Date(Date.UTC(Number(month.slice(0,4)),Number(month.slice(5,7)),0)).toISOString().slice(0,10)].sort()[0];
 const periodKey=start+'/'+end,monthCount=monthFraction(start,end)??0;
 const inPeriod=(d:string)=>d>=start&&d<=end;
 const unavailable=p.loading||Boolean(p.error);
 const costs=useMemo(()=>p.costs.filter(x=>inPeriod(x.date)),[p.costs,start,end]);
 const credits=useMemo(()=>p.privateCredits.filter(x=>inPeriod(x.date)),[p.privateCredits,start,end]);
 const summary=useMemo(()=>summarizeExpenses(costs,credits,settings.rules),[costs,credits,settings.rules]);
 const invoice=p.sources?.invoices?summarizeInvoices(p.sources.invoices,start,end):null;
 const depreciation=settings.depreciation[periodKey]??(summary.asset===0?0:null);
 const operating=unavailable?null:summary.operating;
 const result=invoice?.revenue!=null&&operating!==null&&depreciation!==null?money(invoice.revenue-operating-depreciation):null;
 const tax=reserve(result,settings.taxRate),afterTax=result!==null&&tax!==null?money(result-tax):null;
 const cash=settings.cash.trim()?parseScenarioAmount(settings.cash):null;
 const liquidity=p.bankBalance===null||cash===null||cash<0?null:money(p.bankBalance+cash);
 const optimized=optimize(summary,settings.reductions);
 const optResult=result===null||optimized.profitSaved===null?null:money(result+optimized.profitSaved);
 const dayData=p.time?.dashboard?.days;
 const days=dayData?Object.entries(dayData).filter(([date])=>inPeriod(date)):null;
 const adjustments=p.time?.adjustments.filter(a=>a.start_date<=end&&a.end_date>=start)??[];
 const adjustmentOverlaps=adjustments.some(a=>days?.some(([d])=>d>=a.start_date&&d<=a.end_date));
 const adjustmentPartial=adjustments.some(a=>a.start_date<start||a.end_date>end);
 const adjustedMinutes=adjustments.reduce((sum,a)=>sum+a.minutes*reportOverlapFraction(a.start_date,a.end_date,start,end),0);
 const worked=days&&!p.timeError&&!adjustmentOverlaps&&adjustments.every(a=>a.worked_days!==null)?days.length+adjustments.reduce((sum,a)=>sum+(a.worked_days??0)*reportOverlapFraction(a.start_date,a.end_date,start,end),0):null;
 const available=dayCounts(start,end,settings.weekdays);
 const workedAvailable=days&&!p.timeError&&!adjustments.length?days.filter(([date])=>settings.weekdays.includes(new Date(date+'T00:00:00Z').getUTCDay())).length:null;
 const totalMinutes=days&&!p.timeError&&!adjustmentOverlaps?sumKnown([...days.map(([,d])=>d.total),adjustedMinutes]):null;
 const timeTotal=totalMinutes===null?null:totalMinutes/60;
 const measure=(k:'onsite'|'supplier'|'drive'|'manual'|'unsplit')=>days&&!p.timeError&&days.length?sumKnown(days.map(([,d])=>d[k])):null;
 const billable=settings.billable[periodKey]??null;
 const bankMovement=p.sources?.bank&&!p.sources.bank.incomplete&&p.sources.bank.firstDate&&start>=p.sources.bank.firstDate?money(Object.entries(p.sources.bank.dates).filter(([d])=>inPeriod(d)).reduce((s,[,v])=>s+v,0)):null;
 const remainingVat=invoice?.vatBilled!=null&&summary.complete&&settings.vatReconciled[periodKey]?money(invoice.vatBilled-summary.vatKnown-summary.vatPaid):null;
 const scenario=settings.scenarios.find(s=>s.id===settings.selected)??settings.scenarios[0];
 const projection=simulate(scenario);
 const editScenario=(patch:Partial<Scenario>)=>setSettings(s=>({...s,scenarios:s.scenarios.map(x=>x.id===scenario.id?{...x,...patch}:x)}));
 const setRule=(id:string,patch:Rules[string])=>update('rules',{...settings.rules,[id]:{...settings.rules[id],...patch}});
 const chartData=months.filter(m=>m>=start.slice(0,7)&&m<=end.slice(0,7)).reverse().map(m=>{
   const from=[start,m+'-01'].sort()[1];const to=[end,new Date(Date.UTC(Number(m.slice(0,4)),Number(m.slice(5,7)),0)).toISOString().slice(0,10)].sort()[0];
   const expenses=summarizeExpenses(p.costs.filter(r=>r.date>=from&&r.date<=to),[],settings.rules);
   const inv=p.sources?.invoices?summarizeInvoices(p.sources.invoices,from,to):null;
   const op=unavailable?null:expenses.operating;
   const dep=settings.depreciation[from+'/'+to]??(expenses.asset===0?0:null);
   return {month:m,Omzet:inv?.revenue??null,Kosten:op,Winst:inv?.revenue!=null&&op!==null&&dep!==null?money(inv.revenue-op-dep):null,Liquiditeitsmutatie:p.sources?.bank&&!p.sources.bank.incomplete&&p.sources.bank.firstDate&&from>=p.sources.bank.firstDate?money(Object.entries(p.sources.bank.dates).filter(([d])=>d>=from&&d<=to).reduce((s,[,v])=>s+v,0)):null};
 });
 function importHistorical(){
   if(unavailable||!monthCount)return;
   const values=Object.fromEntries(costKeys.map(k=>[k,null])) as Scenario['costs'];
   const mapped=Object.entries(categoryMap) as Array<[ProjectCostCategory,CostKey]>;
   for(const k of costKeys){const groups=mapped.filter(([,v])=>v===k).map(([c])=>summary.groups[c]);if(groups.length&&groups.every(g=>!g.unknown&&!g.vatUnknown))values[k]=money(groups.reduce((a,g)=>a+g.operating,0)/monthCount);}
   if(scenario.id==='B'){values.materials=0;values.leads=0;}
   editScenario({costs:values});
 }
 function useHistoricalModel(){
   if(unavailable||!monthCount)return;
   const values=Object.fromEntries(costKeys.map(k=>[k,null])) as Scenario['costs'];
   const mapped=Object.entries(categoryMap) as Array<[ProjectCostCategory,CostKey]>;
   for(const k of costKeys){const groups=mapped.filter(([,v])=>v===k).map(([c])=>summary.groups[c]);if(groups.length&&groups.every(g=>!g.unknown&&!g.vatUnknown))values[k]=money(groups.reduce((a,g)=>a+g.operating,0)/monthCount);}
   const hoursPerDay=ratio(billable,worked),extraHours=ratio(timeTotal!==null&&billable!==null?Math.max(0,timeTotal-billable):null,worked);
   const rate=ratio(invoice?.revenue,billable);
   editScenario({costs:values,...(hoursPerDay!==null?{billableHours:hoursPerDay}:{}),...(extraHours!==null?{extraHours}:{}),...(rate!==null?{rate}:{}),...(worked!==null?{daysPerMonth:worked/monthCount}:{}),materialSales:0,extraRevenue:0});
 }
 if(!ready)return <p>Financieel dashboard laden…</p>;
 return <div className="space-y-4 min-w-0">
   {storageError&&<p role="alert" className="text-sm text-destructive">Instellingen konden niet worden opgeslagen.</p>}
   <div className="grid grid-cols-3 gap-1 rounded-lg bg-muted p-1" role="tablist" aria-label="Financiële analyse">{([['history','Historisch resultaat'],['optimize','Kostenoptimalisatie'],['future','Toekomstig potentieel']] as const).map(([id,label])=><button key={id} role="tab" aria-selected={tab===id} className={'rounded-md px-1 py-3 text-xs sm:text-sm break-words '+(tab===id?'bg-background font-semibold shadow':'text-muted-foreground')} onClick={()=>setTab(id)}>{label}</button>)}</div>
   {tab!=='future'&&<div className={panel}>
    <div className="flex flex-wrap gap-3 items-center"><KostenStartDate value={p.startDate} onChange={p.onStartDateChange}/><label className="text-xs text-muted-foreground">Periode <select className="ml-1 rounded-md border bg-background p-2 text-foreground" value={month} onChange={e=>update('month',e.target.value)}><option value="all">Alle maanden</option>{months.map(m=><option key={m}>{m}</option>)}</select></label></div>
    <p className="text-xs text-muted-foreground">{start} t/m {end} · {number(monthCount)} kalendermaanden naar verhouding. Uitgavenbron: geselecteerde Knab-rekening en geregistreerde contante aankopen.</p>
    {p.error&&<div role="alert" className="text-sm text-destructive">{p.error} <Button size="sm" onClick={p.onRetryCosts}>Opnieuw laden</Button></div>}
    {p.sourceError&&<div role="alert" className="text-sm text-destructive">Facturen of bankmutaties konden niet worden opgehaald. <Button size="sm" onClick={p.onRetrySources}>Opnieuw</Button></div>}
    {!p.sources&&!p.sourceError&&<p className="text-xs text-muted-foreground">Financiële bronnen laden…</p>}
   </div>}
   {tab==='history'&&<>
    <section className={panel}><h2 className="font-semibold">Financieel overzicht</h2>
      <Metrics items={[
       ['Gefactureerde omzet excl. btw',currency(invoice?.revenue),'Uitgereikte facturen; geen concepten.'],
       ['Geregistreerde klantbetalingen',currency(invoice?.received),'Op betaaldatum; gekoppelde factuurbetalingen.'],
       ['Operationele kosten',currency(operating),'Na bevestigde aftrekbare btw; betaalde kosten.'],
       ['Indicatief bedrijfsresultaat',currency(result),'Omzet − betaalde bedrijfskosten − afschrijving. Geen volledige boekhouding.'],
       ['IB-reserve',currency(tax),'Positief resultaat × reservepercentage.'],
       ['Resultaat na reserve',currency(afterTax)],
       ['Investeringen (bevestigd)',unavailable?'Onvolledig':currency(summary.asset)],
       ['Aflossingen (geregistreerd)',unavailable?'Onvolledig':currency(summary.debt)],
       ['Netto privé-opnames',unavailable?'Onvolledig':currency(summary.privateNet),'Bankopnames minus bankstortingen.'],
       ['Huidige bekende liquiditeit',currency(liquidity),'Gekoppelde Knab-saldi + opgegeven kas.'],
       ['Openstaande verkoopfacturen (nu)',currency(invoice?.open)],
       ['Totale geregistreerde afschrijvingen en kasuitgaven',unavailable?'Onvolledig':currency(summary.gross),'Inclusief zichtbare interne transfers.']
      ]}/>
      <div className="grid grid-cols-2 gap-3"><Field label="Indicatieve IB-reserve (%)" value={settings.taxRate} max={100} onChange={n=>n!==null&&update('taxRate',n)}/><Field label="Afschrijvingen in geselecteerde periode (€)" value={settings.depreciation[periodKey]??null} onChange={n=>{const next={...settings.depreciation};if(n===null)delete next[periodKey];else next[periodKey]=n;update('depreciation',next);}}/></div>
      <label className="block text-xs text-muted-foreground">Huidig contant saldo (€)<Input className={inputClass} value={settings.cash} onChange={e=>update('cash',e.target.value)} placeholder="Vul ook expliciet 0 in"/></label>
      <Rows items={[[ 'Gekoppelde Knab-saldi (nu)',currency(p.bankBalance)],['Contante privé-inleg (periode)',p.cashDeposits===null?'Onvolledig':currency(p.cashDeposits.filter(x=>!x.conversion&&inPeriod(x.date)).reduce((s,x)=>s+x.amountCents,0)/100)],['Bankmutatie geselecteerde rekening',currency(bankMovement)]]}/>
      <Button variant="outline" size="sm" onClick={p.onManageCashDeposits}>Contante boekingen beheren</Button>
      <p className="text-xs text-muted-foreground">Resultaat blijft onvolledig bij ontbrekende btw, fiscale classificatie, afschrijvingen of factuurgegevens. Ook nog niet betaalde inkoopfacturen, voorraad en andere rekeningen kunnen het werkelijke resultaat veranderen.</p>
    </section>
    <section className={panel}><h2 className="font-semibold">Btw en inkomstenbelasting</h2>
      <Metrics items={[[ 'Btw gefactureerd',currency(invoice?.vatBilled)],['Btw ontvangen op betalingen',currency(invoice?.receivedVat)],['Bevestigde aftrekbare voorbelasting',unavailable?'Onvolledig':currency(summary.vatKnown)],['Uitgaven met onbekende btw-aftrek',unavailable?'Onvolledig':currency(summary.vatUnknown)],['Bevestigde btw-afdrachten',unavailable?'Onvolledig':currency(summary.vatPaid)],['Resterend btw-saldo (indicatief)',currency(remainingVat)]]}/>
      <label className="flex gap-2 items-start text-xs"><input type="checkbox" checked={!!settings.vatReconciled[periodKey]} onChange={e=>update('vatReconciled',{...settings.vatReconciled,[periodKey]:e.target.checked})}/>Ik heb aangifteperioden, btw-afdrachten, eventuele verlegde inkoop-btw en volledigheid gecontroleerd.</label>
      <p className="text-xs text-muted-foreground">Het saldo gebruikt gefactureerde btw minus bevestigde aftrek en afdrachten. Zonder bevestiging is dit geen aangifteberekening. De IB-reserve is evenmin een definitieve belastingberekening.</p>
    </section>
    <section className={panel}><h2 className="font-semibold">Historische bedrijfsprestaties</h2><Metrics items={[
      ['Omzet / maand',currency(ratio(invoice?.revenue,monthCount))],['Kosten / maand',currency(ratio(operating,monthCount))],['Resultaat / maand',currency(ratio(result,monthCount))],['Omzet / werkdag',currency(ratio(invoice?.revenue,worked))],['Resultaat / werkdag',currency(ratio(result,worked))],['Omzet / factureerbaar uur',currency(ratio(invoice?.revenue,billable))],['Resultaat / factureerbaar uur',currency(ratio(result,billable))],['Resultaat / geregistreerd uur',currency(ratio(result,timeTotal))],['Operationele marge',fmtPct(ratio(result,invoice?.revenue))],['Bankmutatie geselecteerde rekening',currency(bankMovement)]
    ]}/>
      <div className="h-64 min-w-0" aria-label="Maandelijkse omzet, kosten en resultaat"><ResponsiveContainer width="100%" height="100%"><BarChart data={chartData}><XAxis dataKey="month" tick={{fontSize:10}}/><YAxis tick={{fontSize:10}} width={55}/><Tooltip formatter={(v:number)=>currency(v)}/><Legend wrapperStyle={{fontSize:11}}/><Bar dataKey="Omzet" fill="#60a5fa"/><Bar dataKey="Kosten" fill="#f87171"/><Bar dataKey="Winst" fill="#34d399"/></BarChart></ResponsiveContainer></div>
      <div className="h-52 min-w-0" aria-label="Maandelijkse bankmutaties"><ResponsiveContainer width="100%" height="100%"><LineChart data={chartData}><XAxis dataKey="month" tick={{fontSize:10}}/><YAxis width={55} tick={{fontSize:10}}/><Tooltip formatter={(v:number)=>currency(v)}/><Line dataKey="Liquiditeitsmutatie" stroke="#60a5fa" connectNulls={false}/></LineChart></ResponsiveContainer></div><p className="text-xs text-muted-foreground">Bankmutaties zijn geen totale historische liquiditeit. Een betrouwbaar beginsaldo en historische kasstanden ontbreken hier.</p>
    </section>
    <section className={panel}><h2 className="font-semibold">Tijd en productiviteit</h2><Days value={settings.weekdays} onChange={d=>update('weekdays',d)}/>
     <Field label="Bevestigde factureerbare uren (deze periode)" value={billable} onChange={n=>{const next={...settings.billable};if(n===null)delete next[periodKey];else next[periodKey]=n;update('billable',next);}}/>
     <Rows items={[
      ['Kalenderdagen (inclusief grenzen)',number(available?.days)],['Beschikbare werkdagen',number(available?.available)],['Geregistreerde gewerkte dagen',number(worked)],['Niet-gewerkte beschikbare dagen',number(available&&workedAvailable!==null?available.available-workedAvailable:null)],['Factureerbare uren',number(billable)],['Uren op locatie',number(ratio(measure('onsite'),60))],['Handmatig geregistreerde uren',number(ratio(measure('manual'),60))],['Reistijd',number(ratio(measure('drive'),60))],['Leveranciersbezoeken',number(ratio(measure('supplier'),60))],['Totaal geregistreerde uren',number(timeTotal)],['Gemiddelde uren / dag',number(ratio(timeTotal,worked))],['Benutting werkdagen',fmtPct(ratio(workedAvailable,available?.available))],['Factureerbaarheid geregistreerde uren',fmtPct(billable!==null&&timeTotal!==null&&billable<=timeTotal?ratio(billable,timeTotal):null)]
     ]}/>
     <p className="text-xs text-muted-foreground">GPS is geen bewijs van factureerbare tijd. Bij overlappende of onduidelijke registraties wordt het totaal niet geschat. Niet-geregistreerde administratie ontbreekt. {adjustmentPartial?'Periodecorrecties zijn naar verhouding geschat. ':''}{adjustmentOverlaps?'Periodecorrectie overlapt geregistreerde werkdagen. ':''}{days?.some(([,d])=>d.overlap)?'Er zijn overlappende tijdregistraties. ':''}{p.timeError?'Uren konden niet worden geladen.':''}</p>
    </section>
   </>}
   {tab==='optimize'&&<>
    <section className={panel}><h2 className="font-semibold">Uitgavenanalyse</h2>
      {unavailable?<p>Kosten onvolledig.</p>:<>
      <Metrics items={[[ 'Bruto geregistreerde uitgaven',currency(summary.gross)],['Som categorieën',currency(summary.categorySum)],['Aansluitverschil',currency(summary.delta)],['Privé-stortingen apart',currency(summary.privateIn)],['Externe uitgaven',currency(summary.external)],['Interne overboekingen (zichtbaar)',currency(summary.internal)]]}/>
      <p className="text-xs text-muted-foreground">Privé-stortingen verlagen alleen netto privé-opnames. Geen saldering in de bruto categorieën. {summary.duplicates} dubbele regels overgeslagen; {summary.allocationIssues} ongeldige verdelingen naar Overig verplaatst; {summary.invalid} ongeldige regels.</p>
      {Object.values(summary.groups).sort((a,b)=>b.gross-a.gross).map(g=>{
        const label=p.categories.find(x=>x.value===g.category)?.label??g.category;
        const reduction=settings.reductions[g.category];const saved=reduction==='all'?g.external:Math.min(g.external,reduction??0);
        const defaultKind=defaultKinds[g.category];
        return <details key={g.category} className="rounded-lg border border-border p-3"><summary className="cursor-pointer space-y-1"><div className="flex justify-between gap-2 text-sm"><span>{label} · {g.count}</span><strong>{currency(g.gross)}</strong></div><div className="h-2 rounded-full bg-muted"><div className="h-full rounded-full bg-primary" style={{width:Math.min(100,(ratio(g.gross,summary.gross)??0)*100)+'%'}}/></div><div className="text-xs text-muted-foreground">{fmtPct(ratio(g.gross,summary.gross))} · {currency(ratio(g.gross,monthCount))}/maand · na besparing {currency(g.gross-saved)}</div></summary>
        <div className="mt-3 space-y-3">
          <div className="grid grid-cols-2 gap-2"><Field label="Besparing in euro (extern)" value={saved} max={g.external} onChange={n=>update('reductions',{...settings.reductions,[g.category]:n??0})}/><label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={reduction==='all'} onChange={e=>update('reductions',{...settings.reductions,[g.category]:e.target.checked?'all':0})}/>Alles weglaten</label></div>
          <div className="grid grid-cols-2 gap-2"><label className="text-xs text-muted-foreground">Fiscale classificatie<select className="block w-full rounded-md border bg-background p-2 text-foreground" value={settings.rules[g.category]?.kind??defaultKind} onChange={e=>setRule(g.category,{kind:e.target.value as ExpenseKind})}>{Object.entries(kindLabels).filter(([k])=>k!=='internal').map(([k,v])=><option value={k} key={k}>{v}</option>)}</select></label><Field label="Aftrekbare btw (%) bij bewijs" value={settings.rules[g.category]?.deductibleVat} max={100} onChange={n=>setRule(g.category,{deductibleVat:n??undefined})}/></div>
          {g.parts.map((r,i)=><div key={r.id+':'+i} className="border-t pt-2 text-xs space-y-1"><div className="flex justify-between gap-2"><span className="break-all">{r.date} · {r.name}</span><strong>{currency(r.gross)}</strong></div><div className="grid grid-cols-2 gap-2"><label>Classificatie<select className="block w-full rounded-md border bg-background p-1" value={settings.rules[r.id]?.kind??r.kind} onChange={e=>setRule(r.id,{kind:e.target.value as ExpenseKind})}>{Object.entries(kindLabels).filter(([k])=>k!=='internal'||r.kind==='internal').map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label><Field label="Btw-aftrek (%)" value={settings.rules[r.id]?.deductibleVat??settings.rules[g.category]?.deductibleVat} max={100} onChange={n=>setRule(r.id,{deductibleVat:n??undefined})}/></div></div>)}
        </div></details>;
      })}
      </>}
    </section>
    <section className={panel}><h2 className="font-semibold">Geoptimaliseerd historisch resultaat</h2>
      <Metrics items={[[ 'Werkelijk indicatief resultaat',currency(result)],['Hypothetische bruto besparing',unavailable?'Onvolledig':currency(optimized.saved)],['Bedrijfsresultaatverbetering',unavailable?'Onvolledig':currency(optimized.profitSaved)],['Geoptimaliseerd resultaat',currency(optResult)],['Huidig saldo + bruto besparing',currency(liquidity!==null&&!unavailable?liquidity+optimized.saved:null),'Voor extra btw-/belastingeffecten, geen historische eindstand.'],['Verschil na btw, vóór IB',currency(optimized.vatSaved!==null&&!unavailable?optimized.saved-optimized.vatSaved:null)]]}/>
      {optimized.materialWarning&&<p role="alert" className="text-sm text-amber-500">Materiaalbesparing kan ook materiaalverkopen en omzet verminderen. De simulatie houdt omzet voorlopig gelijk.</p>}
      <p className="text-xs text-muted-foreground">Aflossingen, privé en bedrijfsmiddelen verbeteren niet automatisch de winst. Besparingen binnen gemengde categorieën worden proportioneel verdeeld; afschrijving en belastingeffecten moeten afzonderlijk worden beoordeeld.</p>
    </section>
   </>}
   {tab==='future'&&<>
    <section className={panel}><h2 className="font-semibold">Verdienmodel</h2>
      <label className="text-xs text-muted-foreground">Scenario<select className="block w-full rounded-md border bg-background p-2 text-foreground" value={scenario.id} onChange={e=>update('selected',e.target.value)}>{settings.scenarios.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
      <label className="text-xs text-muted-foreground">Naam<Input value={scenario.name} onChange={e=>editScenario({name:e.target.value})}/></label>
      <div className="flex flex-wrap gap-2"><Button variant="outline" size="sm" onClick={()=>{const id=crypto.randomUUID();setSettings(s=>({...s,selected:id,scenarios:[...s.scenarios,{...scenario,id,name:scenario.name+' (kopie)',costs:{...scenario.costs}}]}));}}>Scenario kopiëren</Button>{settings.scenarios.length>3&& !['A','B','C'].includes(scenario.id)&&<Button variant="outline" size="sm" onClick={()=>setSettings(s=>({...s,selected:'B',scenarios:s.scenarios.filter(x=>x.id!==scenario.id)}))}>Scenario verwijderen</Button>}</div>
      {scenario.id==='A'&&<><Button variant="outline" size="sm" onClick={useHistoricalModel}>Historische prestaties overnemen</Button><p className="text-xs text-muted-foreground">Historisch effectief omzetuurtarief bevat materiaalomzet. Voeg die niet opnieuw als extra omzet toe. Ontbrekende uren of kosten moeten handmatig worden ingevuld.</p></>}
      <div className="grid grid-cols-2 lg:grid-cols-3 gap-3">
       {([
       ['rate','Uurtarief excl. btw (€)'],['billableHours','Factureerbare uren / dag',24],['extraHours','Extra tijd / werkdag (reis, acquisitie, administratie)',24],['daysPerMonth','Werkdagen / maand',31],['months','Werkmaanden',1200],['outage','Uitval (%)',100],['extraRevenue','Overige omzet / maand excl. btw (€)'],['materialSales','Materiaalverkopen / maand excl. btw (€)'],['taxRate','IB-reserve (%)',100]
       ] as Array<[keyof Scenario,string,number?]>).map(([k,l,max])=><Field key={k} label={l} value={scenario[k] as number} max={max} onChange={n=>n!==null&&editScenario({[k]:n})}/>)}
      </div>
      <div className="grid grid-cols-2 gap-2"><label className="text-xs text-muted-foreground">Exacte begindatum<Input type="date" value={scenario.start} onChange={e=>editScenario({start:e.target.value})}/></label><label className="text-xs text-muted-foreground">Exacte einddatum<Input type="date" value={scenario.end} onChange={e=>editScenario({end:e.target.value})}/></label></div>
      <div className="flex justify-between items-center"><span className="text-xs text-muted-foreground">Werkdagen/week: {scenario.weekdays.length}</span><Button variant="ghost" size="sm" onClick={()=>editScenario({start:'',end:''})}>Maandmodel gebruiken</Button></div><Days value={scenario.weekdays} onChange={d=>editScenario({weekdays:d})}/>
      <p className="text-xs text-muted-foreground">Zonder exacte datums geldt het ingevoerde aantal dagen per maand; met datums gelden de aangevinkte weekdagen inclusief beide datums. Uitval is een verwachting. Maandlasten in deelmaanden naar kalenderdagen.</p>
    </section>
    <section className={panel}><h2 className="font-semibold">Zakelijke maandlasten</h2><p className="text-xs text-muted-foreground">Voer bedragen excl. aftrekbare btw in, inclusief niet-aftrekbare btw. Vul 0 expliciet in voor kosten die niet gelden.</p>
      <div className="flex flex-wrap gap-2"><Button size="sm" variant="outline" onClick={importHistorical}>Historische kosten overnemen</Button><Button size="sm" variant="outline" onClick={()=>editScenario({costs:Object.fromEntries(costKeys.map(k=>[k,0])) as Scenario['costs']})}>Alle maandkosten op 0</Button></div>
      <div className="grid grid-cols-2 lg:grid-cols-3 gap-3">{costKeys.map(k=><Field key={k} label={costLabels[k]+' (€)'} value={scenario.costs[k]} onChange={n=>editScenario({costs:{...scenario.costs,[k]:n}})}/>)}</div>
      <h3 className="font-semibold text-sm">Privé en eenmalige cashflow</h3>
      <div className="grid grid-cols-2 lg:grid-cols-3 gap-3">
       <Field label="Privélevensonderhoud / maand (€)" value={scenario.privateMonthly} onChange={n=>editScenario({privateMonthly:n})}/>
       <Field label="Hotel / wonen / maand (€)" value={scenario.housingMonthly} onChange={n=>n!==null&&editScenario({housingMonthly:n})}/>
       <label className="text-xs text-muted-foreground">Woonkostenclassificatie<select className="block w-full rounded-md border bg-background p-2" value={scenario.housingBusiness?'business':'private'} onChange={e=>editScenario({housingBusiness:e.target.value==='business'})}><option value="private">Privé</option><option value="business">Zakelijk</option></select></label>
       <Field label="Eenmalige bedrijfsmiddelen (€)" value={scenario.investments} onChange={n=>n!==null&&editScenario({investments:n})}/>
       <Field label="Eenmalige direct aftrekbare kosten (€)" value={scenario.expensedInvestment} onChange={n=>n!==null&&editScenario({expensedInvestment:n})}/>
       <Field label="Afschrijving / maand (€)" value={scenario.depreciationMonthly} onChange={n=>n!==null&&editScenario({depreciationMonthly:n})}/>
       <Field label="Eenmalige schuldaflossing (€)" value={scenario.debt} onChange={n=>n!==null&&editScenario({debt:n})}/>
      </div><p className="text-xs text-muted-foreground">Boek een uitgave maar één keer: als maandkost, direct aftrekbare eenmalige uitgave of bedrijfsmiddel. Afschrijving is geen kasuitgave. Prognose veronderstelt tijdige betaling en neutrale btw-cashflow.</p>
    </section>
    <section className={panel}><h2 className="font-semibold">Verwacht resultaat</h2>
      {!projection?<p role="alert" className="text-sm text-destructive">Controleer de periode en invoerwaarden.</p>:<Metrics items={[
       ['Omzet / werkdag',currency(projection.dayRevenue)],['Omzet / week',currency(projection.weekRevenue)],['Omzet / maand',currency(projection.monthRevenue)],['Omzet volledige periode',currency(projection.revenue)],['Operationele bedrijfskosten',currency(projection.operating)],['Winst vóór IB-reserve',currency(projection.preTax)],['IB-reserve',currency(projection.tax)],['Winst na IB-reserve',currency(projection.afterTax)],['Cashflow na investering / aflossing',currency(projection.cash)],['Vrij besteedbaar',currency(projection.free)],['Winst na reserve / totaal uur',currency(projection.effectiveHour)],['Winst na reserve / werkdag',currency(projection.effectiveDay)],['Break-evenomzet / maand',currency(projection.breakEven)],['Break-evenuurtarief excl. btw',currency(projection.breakEvenRate)],['Verwachte werkdagen',number(projection.workedDays)],['Factureerbare uren',number(projection.billable)],['Totale tijdsinvestering (u)',number(projection.totalHours)],['Vrije cashflow / totaal uur',currency(projection.freePerHour)]
      ]}/>}
      <p className="text-xs text-muted-foreground">Omzet = tarief × factureerbare uren × verwachte werkdagen + extra omzet. Winst = omzet − kosten − afschrijving. Vrije cashflow = winst na reserve + afschrijving − bedrijfsmiddelen − aflossing − privé. Break-even dekt bedrijfskosten, niet privé-uitgaven.</p>
    </section>
    <section className={panel}><h2 className="font-semibold">Scenariovergelijking</h2>
     <div className="overflow-x-auto"><table className="w-full text-xs whitespace-nowrap"><thead><tr>{['Scenario','Omzet','Kosten','Winst vóór IB','IB-reserve','Winst na IB','Vrije cashflow','Uren','Winst/u','Vrij/u'].map(h=><th key={h} className="p-2 text-left">{h}</th>)}</tr></thead><tbody>{settings.scenarios.map(s=>{const r=simulate(s);return <tr key={s.id} className="border-t">{[s.name,currency(r?.revenue),currency(r?.operating),currency(r?.preTax),currency(r?.tax),currency(r?.afterTax),currency(r?.free),number(r?.totalHours),currency(r?.effectiveHour),currency(r?.freePerHour)].map((v,i)=><td key={i} className="p-2">{v}</td>)}</tr>})}</tbody></table></div>
     <h3 className="text-sm font-semibold">Vrije cashflow per aantal werkmaanden</h3><div className="overflow-x-auto"><table className="w-full whitespace-nowrap text-xs"><thead><tr><th className="p-2 text-left">Scenario</th>{[1,2,3,4,6,12].map(m=><th key={m} className="p-2">{m} mnd</th>)}</tr></thead><tbody>{settings.scenarios.map(s=><tr key={s.id} className="border-t"><td className="p-2">{s.name}</td>{[1,2,3,4,6,12].map(m=><td className="p-2 text-right" key={m}>{currency(simulate({...s,months:m,start:'',end:''})?.free)}</td>)}</tr>)}</tbody></table></div>
     <p className="text-xs text-muted-foreground">Vergelijking gebruikt het maandmodel; eenmalige investeringen en aflossingen worden per scenario één keer afgetrokken. Instellingen worden per gebruiker op dit apparaat bewaard.</p>
    </section>
   </>}
 </div>;
}
