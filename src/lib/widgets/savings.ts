export interface SavingsAccount { iban: string; name: string; opening_cents: number; opening_at: string; archived: boolean; opening_revision?:string }
export interface Entry { id: string; iban: string; kind: 'rente'|'correctie'|'afstemming'|'oud_beginsaldo'; cents: number; at: string; note: string }
export interface Review { source_iban: string; source_ref: string; iban: string|null; anchor: string; include: boolean }
export interface Booking { source: string; ref: string; other: string; cents: number; day: string; at: string; currency: string; hint: boolean; label: string }
export const dayNL = (date: Date) => new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Amsterdam'}).format(date);
export const normalizeIban = (s: string) => s.replace(/\s/g,'').toUpperCase();
export function validIban(s: string) {
  if (!/^NL\d{2}KNAB\d{10}$/.test(s)) return false;
  const expanded = (s.slice(4)+s.slice(0,4)).replace(/[A-Z]/g,c=>String(c.charCodeAt(0)-55));
  return [...expanded].reduce((r,n)=>(r*10+Number(n))%97,0)===1;
}
export function validSavingsNumber(value:string){ return /^\d{8}$/.test(value)||validIban(value); }
export function calculateSavings(account: SavingsAccount, entries: Entry[], bookings: Booking[], reviews: Review[]) {
  const history = entries.filter(e=>e.iban===account.iban).sort((a,b)=>Date.parse(a.at)-Date.parse(b.at)||a.id.localeCompare(b.id));
  const anchor = history.filter(e=>e.kind==='afstemming' && Date.parse(e.at)>=Date.parse(account.opening_at)).at(-1);
  const at = anchor?.at ?? account.opening_at, epoch = anchor?.id ?? account.opening_revision ?? 'opening';
  const day = dayNL(new Date(at));
  let cents = Number(anchor?.cents ?? account.opening_cents);
  const movements = [{at:account.opening_at, cents:Number(account.opening_cents), label:'Beginsaldo'}];
  for (const e of history) {
    movements.push({at:e.at, cents:Number(e.cents), label:(e.kind==='oud_beginsaldo'?'Oud beginsaldo':e.kind) + (e.note ? ' · '+e.note : '')});
    if ((e.kind==='correctie'||e.kind==='rente') && Date.parse(e.at)>Date.parse(at)) cents+=Number(e.cents);
  }
  const decisions = new Map(reviews.map(r=>[JSON.stringify([r.source_iban,r.source_ref]),r]));
  const deltas = history.filter(e=>(e.kind==='correctie'||e.kind==='rente') && Date.parse(e.at)>Date.parse(at)).map(e=>({at:e.at,cents:Number(e.cents)}));
  const pending: Booking[] = [];
  const seen = new Set<string>();
  for (const b of bookings) {
    const key = JSON.stringify([b.source,b.ref]);
    if (seen.has(key) || b.source===account.iban) continue;
    seen.add(key);
    const r=decisions.get(key);
    if (r ? r.iban!==account.iban : b.other!==account.iban && (b.other || !b.hint)) continue;
    const exact = b.other===account.iban;
    const before = b.at ? Date.parse(b.at)<=Date.parse(at) : b.day && b.day<day;
    const booked = r?.anchor===epoch ? r.include : undefined;
    const uncertain = !exact || !b.day || (!b.at && b.day===day) || b.ref.startsWith('row:');
    if (b.currency!=='EUR') { if (!before && booked!==false) pending.push(b); continue; }
    if (before || booked===false) {
      if (exact || r?.iban===account.iban) movements.push({at:b.at||b.day,cents:-b.cents,label:'Verwerkt in eerdere periode'});
      continue;
    }
    if (booked!==true && uncertain) { pending.push(b); continue; }
    const delta=-b.cents;
    cents+=delta;
    deltas.push({at:b.at||b.day,cents:delta});
    movements.push({at:b.at||b.day,cents:delta,label:delta>0?'Storting':'Opname'});
  }
  movements.sort((a,b)=>b.at.localeCompare(a.at));
  let running=Number(anchor?.cents??account.opening_cents);
  const trend=[running,...deltas.sort((a,b)=>a.at.localeCompare(b.at)).map(d=>(running+=d.cents))].slice(-14).map(c=>c/100);
  return {cents,epoch,at,history:movements,pending,trend};
}
