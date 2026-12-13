'use client';
import {useCallback,useEffect,useState,type FormEvent} from 'react';
import type {User} from 'firebase/auth';
import {Download,RefreshCw,Smartphone,Link2,Wallet} from 'lucide-react';
import type {WidgetBank} from '@/lib/widgets/bank';
import type {Metric} from '@/lib/widgets/snapshot';
type Prefs={goal?:number;date?:string;defaultMetric?:string;hideAmounts?:boolean;scenario?:string;checking?:string[]};
type Overview={bank:WidgetBank;bankUnavailable?:boolean;snapshot:{items:Metric[];generatedAt:string};prefs:Prefs;devices:{id:string;name:string;lastSeen:number;revoked:boolean;expires:number}[];plans:{id:string;name:string}[]};
const euros=(c:number)=>new Intl.NumberFormat('nl-NL',{style:'currency',currency:'EUR'}).format(c/100);
const when=(v:string|number|null)=>v?new Date(v).toLocaleString('nl-NL'):'Nog niet gesynchroniseerd';
function localNow(v?:string){const d=v?new Date(v):new Date();return new Date(+d-d.getTimezoneOffset()*60000).toISOString().slice(0,16)}
const time=(v:FormDataEntryValue|null)=>new Date(String(v)).toISOString();
const cents=(v:FormDataEntryValue|null)=>Math.round(Number(String(v).replace(',','.'))*100);
const field='min-w-0 w-full rounded-md border border-white/25 bg-neutral-950 p-2 text-white';
const primary='inline-flex items-center justify-center gap-2 rounded-md bg-red-700 px-4 py-2 font-semibold text-white disabled:opacity-50';
const secondary='inline-flex items-center justify-center gap-2 rounded-md border border-white/25 px-3 py-2 text-sm hover:bg-white/10 disabled:opacity-50';
const panel='space-y-3 rounded-xl border border-white/20 bg-neutral-950 p-3 sm:p-5';
const form='grid min-w-0 gap-3 sm:grid-cols-2';
function Field({label,children}:{label:string;children:React.ReactNode}){return <label className="grid min-w-0 gap-1 text-sm text-neutral-300">{label}{children}</label>}
export default function WidgetSettings({user}:{user:Pick<User,'getIdToken'>}){
 const [data,setData]=useState<Overview|null>(null),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[code,setCode]=useState<{code:string;expires:number}|null>(null);
 const api=useCallback(async(body?:Record<string,unknown>,fresh=false)=>{
   const r=await fetch('/api/widgets/manage'+(fresh?'?refresh=1':''),{method:body?'POST':'GET',cache:'no-store',headers:{Authorization:'Bearer '+await user.getIdToken(),'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined});
   const v=await r.json();if(!r.ok)throw Error(v.error||'Laden mislukt.');return v;
 },[user]);
 const refresh=useCallback(async(fresh=false)=>{setBusy(true);setMessage('');try{setData(await api(undefined,fresh))}catch(e){setMessage((e as Error).message)}finally{setBusy(false)}},[api]);
 useEffect(()=>{void refresh()},[refresh]);
 useEffect(()=>{if(!code)return;const timer=setTimeout(()=>setCode(null),Math.max(0,code.expires-Date.now()));return()=>clearTimeout(timer)},[code]);
 async function save(body:Record<string,unknown>,after?:()=>void){
   setBusy(true);setMessage('');try{const r=await api(body);if(body.action==='pair')setCode(r);else {after?.();setData(await api());setMessage('Opgeslagen.')}}catch(e){setMessage((e as Error).message)}finally{setBusy(false)}
 }
 function submit(e:FormEvent<HTMLFormElement>,build:(d:FormData)=>Record<string,unknown>,reset=false){
   e.preventDefault();const target=e.currentTarget,payload=build(new FormData(target));
   if(payload.action==='entry'||payload.action==='opening'){const encoded=JSON.stringify(payload);if(target.dataset.payload!==encoded){target.dataset.payload=encoded;target.dataset.request=crypto.randomUUID()}payload.id=target.dataset.request}
   void save(payload,reset?()=>{target.reset();delete target.dataset.payload}:undefined);
 }
 return <section className="space-y-4 text-white"><header className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-2xl font-bold">Widgets</h2><div className="flex flex-wrap gap-2">
 <a href="https://github.com/dylanvroegop/studio/releases/latest/download/Calvora-Widgets.apk" className={primary}><Download size={16}/>Download APK</a>
 <button className={secondary} disabled={busy} onClick={()=>refresh(true)}><RefreshCw size={16}/>Synchroniseren</button></div></header>
 {message&&<p role="status" className="rounded-md border p-2">{message}</p>}
 {!data&&<p>{busy?'Widgetgegevens laden…':'Ververs om opnieuw te proberen.'}</p>}
 {data&&<>
 <div className={panel}><h3 className="flex items-center gap-2 font-semibold"><Wallet size={19}/>Zakelijke spaarrekeningen</h3>
 {data.bankUnavailable&&<p role="status">Bankgegevens tijdelijk niet bereikbaar.</p>}
 {!data.bankUnavailable&&!data.bank.savings.length&&<p className="text-sm text-neutral-300">Neem het actuele saldo en de peiltijd over uit Knab.</p>}
 {data.bank.savings.map(s=><details key={s.iban} className="rounded-lg border border-white/15 p-3"><summary className="cursor-pointer"><strong>{s.name}</strong> · {euros(s.cents)} {s.archived?' · Gearchiveerd':''}<small className="block">{s.source} · {when(s.lastSync)} {s.warning&&' · '+s.warning}</small></summary>
 <div className="mt-3 space-y-4"><p className="break-all text-sm">{s.iban}</p>
 <form className={form} onSubmit={e=>submit(e,d=>({action:'account',iban:s.iban,name:d.get('name'),archived:d.has('archived')}))}>
 <Field label="Rekeningnaam"><input className={field} name="name" defaultValue={s.name} maxLength={80} required/></Field><label className="self-end"><input name="archived" type="checkbox" defaultChecked={s.archived}/> Archiveren</label><button disabled={busy} className={secondary}>Rekening opslaan</button></form>
 <details><summary>Beginsaldo en peiltijd corrigeren</summary><form key={s.opening_revision} className={form+' mt-2'} onSubmit={e=>submit(e,d=>({action:'opening',iban:s.iban,revision:s.opening_revision,cents:cents(d.get('opening')),at:time(d.get('start'))}))}>
 <Field label="Gecorrigeerd beginsaldo (€)"><input className={field} name="opening" type="number" step=".01" defaultValue={s.opening_cents/100} required/></Field>
 <Field label="Gecorrigeerde peiltijd"><input className={field} name="start" type="datetime-local" defaultValue={localNow(s.opening_at)} required/></Field><button className={secondary} disabled={busy}>Beginsaldo corrigeren</button></form></details>
 <form className={form} onSubmit={e=>submit(e,d=>({action:'entry',iban:s.iban,kind:d.get('kind'),cents:cents(d.get('amount')),at:time(d.get('at')),note:d.get('note')}),true)}>
 <Field label="Boeking"><select className={field} name="kind"><option value="afstemming">Afstemmen op werkelijk saldo</option><option value="rente">Rente bijschrijven</option><option value="correctie">Correctie (+ / −)</option></select></Field>
 <Field label="Bedrag (€)"><input className={field} type="number" step=".01" name="amount" required/></Field><Field label="Peildatum en tijd"><input className={field} type="datetime-local" name="at" defaultValue={localNow()} required/></Field>
 <Field label="Toelichting"><input className={field} name="note" maxLength={200}/></Field><button className={secondary} disabled={busy}>Boeking opslaan</button></form>
 {s.pending.length>0&&<div><h4>Te beoordelen ({s.pending.length})</h4>{s.pending.map(b=><div className="space-y-1 border-b border-white/15 py-2 text-sm" key={b.source+b.ref}><div>{b.day||'Datum onbekend'} · {b.currency==='EUR'?euros(-b.cents):b.currency} · {b.label}</div><div>Via …{b.source.slice(-4)}</div><div className="flex flex-wrap gap-1">{[['include','Meetellen'],['opening','Zit in beginsaldo'],['ignore','Geen spaarboeking']].map(([decision,title])=><button className={secondary} key={decision} disabled={busy} onClick={()=>save({action:'review',iban:s.iban,source:b.source,ref:b.ref,epoch:s.epoch,decision})}>{title}</button>)}</div></div>)}</div>}
 <details><summary>Transactiegeschiedenis ({s.history.length})</summary><ol className="max-h-72 overflow-auto text-sm">{s.history.map((x,i)=><li key={i} className="flex justify-between gap-2 border-b border-white/10 py-1"><span>{x.at.length===10?x.at:when(x.at)} · {x.label}</span><span className={x.cents>0?'text-green-400':''}>{euros(x.cents)}</span></li>)}</ol></details>
 </div></details>)}
 <details open={!data.bank.savings.length}><summary>Spaarrekening toevoegen</summary><form className={form+' mt-3'} onSubmit={e=>submit(e,d=>({action:'add',iban:d.get('iban'),name:d.get('name'),at:time(d.get('at')),cents:cents(d.get('amount'))}),true)}>
 <Field label="Naam"><input className={field} name="name" required maxLength={80}/></Field><Field label="Knab-IBAN of 8-cijferig spaarnummer"><input className={field} name="iban" autoCapitalize="characters" required/></Field>
 <Field label="Beginsaldo (€)"><input className={field} name="amount" type="number" step=".01" required/></Field><Field label="Peildatum en tijd"><input className={field} name="at" type="datetime-local" defaultValue={localNow()} required/></Field>
 <button className={primary} disabled={busy}>Spaarrekening toevoegen</button></form></details></div>
 <div className={panel}><h3 className="flex items-center gap-2 font-semibold"><Smartphone size={18}/>Apparaten</h3>
 <button className={primary} disabled={busy} onClick={()=>save({action:'pair'})}><Link2 size={16}/>Koppelcode maken</button>
 {code&&<div className="space-y-2"><p className="break-all select-all font-mono">{code.code}</p><button className={secondary} onClick={()=>navigator.clipboard.writeText(code.code).then(()=>setMessage('Code gekopieerd.')).catch(()=>setMessage('Selecteer en kopieer de code.'))}>Kopiëren</button><p className="text-xs">Geldig tot {when(code.expires)}</p></div>}
 {data.devices.map(d=><div key={d.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-white/15 pt-2"><div>{d.name}<p className="text-xs">{d.revoked?'Ontkoppeld':d.expires<Date.now()?'Toegang verlopen':when(d.lastSeen)}</p></div>{!d.revoked&&<button className={secondary} disabled={busy} onClick={()=>save({action:'revoke',id:d.id})}>Toegang intrekken</button>}</div>)}</div>
 <div className={panel}><h3 className="font-semibold">Widgetinstellingen</h3><form key={JSON.stringify(data.prefs)} className={form} onSubmit={e=>submit(e,d=>({action:'settings',goal:cents(d.get('goal')),date:d.get('date'),defaultMetric:d.get('metric'),hideAmounts:d.has('hide'),scenario:d.get('scenario'),checking:d.getAll('checking')}))}>
 <Field label="Spaardoel (€)"><input className={field} name="goal" type="number" min="0" step=".01" defaultValue={(data.prefs.goal??0)/100}/></Field>
 <Field label="Aftellen tot"><input className={field} type="date" name="date" defaultValue={data.prefs.date}/></Field>
 <Field label="Standaardwidget"><select className={field} name="metric" defaultValue={data.prefs.defaultMetric||'savings'}>{data.snapshot.items.map(m=><option key={m.id} value={m.id}>{m.title}</option>)}<option value="overview">Overzicht</option></select></Field>
 <Field label="Scenario voor onafhankelijkheid"><select className={field} name="scenario" defaultValue={data.prefs.scenario||''}><option value="">Kies een opgeslagen scenario</option>{data.plans.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>
 <fieldset className="space-y-1"><legend className="text-sm">Zakelijke betaalrekeningen</legend>{data.bank.direct.filter(a=>!a.savings).map(a=><label key={a.key} className="block text-sm"><input type="checkbox" name="checking" value={a.key} defaultChecked={data.prefs.checking?.includes(a.key)}/> {a.name} · …{a.iban.slice(-4)}</label>)}<small>Leeg gebruikt de zakelijke indeling uit Vision.</small></fieldset>
 <label><input name="hide" type="checkbox" defaultChecked={data.prefs.hideAmounts}/> Bedragen op apparaten verbergen</label><button disabled={busy} className={primary}>Instellingen opslaan</button></form></div>
 <details className={panel}><summary>Widgetgegevens · {when(data.snapshot.generatedAt)}</summary><dl className="grid gap-2 sm:grid-cols-2">{data.snapshot.items.map(m=><div className="border-t border-white/15 pt-1" key={m.id}><dt className="text-sm text-neutral-400">{m.title}</dt><dd>{m.value}<small className="block">{m.detail}</small></dd></div>)}</dl></details>
 </>}</section>
}