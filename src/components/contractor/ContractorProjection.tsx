'use client';

import { useState } from 'react';
import { format } from 'date-fns';
import { nl } from 'date-fns/locale';
import { CalendarDays, ChevronDown, Plus, Trash2, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Calendar } from '@/components/ui/calendar';
import { Card } from '@/components/ui/card';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Input } from '@/components/ui/input';
import { addDays, mondayOf, type ContractorState, type ProjectionSettings, type SideJob, type WeekInvoice } from '@/lib/contractor';
import {
  defaultProjection, monthlyCosts, projectContractor, projectionBasis, projectionDates,
  type Milestone, type ProjectionBasis, type ProjectionResult,
} from '@/lib/contractor-projection';
import { cn } from '@/lib/utils';

const money = new Intl.NumberFormat('nl-NL', { style: 'currency', currency: 'EUR' });
const number = new Intl.NumberFormat('nl-NL', { maximumFractionDigits: 2 });
const monthDay = new Intl.DateTimeFormat('nl-NL', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const short = (day: string) => monthDay.format(new Date(day + 'T12:00:00Z'));
const full = (day: string) => short(day) + ' ' + day.slice(0, 4);
const muted = 'text-xs text-muted-foreground';
const panel = 'space-y-3 p-4 hover:translate-y-0 sm:p-5';
const monthlyLabels: Record<keyof ProjectionSettings['monthly'], string> = {
  lease: 'Leasebus', storage: 'Opslag', phone: 'Telefoon', subscriptions: 'Abonnementen',
  accountant: 'Boekhouder', food: 'Boodschappen', transport: 'Overig vervoer', other: 'Overige kosten',
};
type Update = (patch: Partial<ProjectionSettings>) => void;
interface SettingsProps {
  settings: ProjectionSettings;
  update: Update;
}

function Amount({ label, value, onChange, max = 1_000_000 }: {
  label: string; value: number; onChange: (value: number) => void; max?: number;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  return <label className="block min-w-0 space-y-1">
    <span className={muted}>{label}</span>
    <Input type="number" inputMode="decimal" min={0} step="0.01" max={max} value={draft ?? value}
      onFocus={e => e.target.select()} onBlur={() => setDraft(null)}
      onChange={e => {
        const amount = Math.min(max, Math.max(0, Math.round(Number(e.target.value) * 100) / 100));
        setDraft(Number(e.target.value) === amount ? e.target.value : String(amount));
        onChange(amount);
      }} />
  </label>;
}

function PickDay({ label, value, min, onPick, disabled }: {
  label: string; value?: string; min: string; onPick: (day: string) => void; disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const selected = value ? new Date(value + 'T12:00:00') : undefined;
  const first = new Date(min + 'T12:00:00');
  return <Popover open={open} onOpenChange={setOpen}>
    <PopoverTrigger asChild>
      <Button type="button" variant="outline" aria-label={label + (value ? ' ' + full(value) : '')}
        disabled={disabled} className="w-full px-2 font-normal">
        <CalendarDays />{value ? full(value) : label}
      </Button>
    </PopoverTrigger>
    <PopoverContent align="end" className="w-auto p-0">
      <Calendar mode="single" locale={nl} selected={selected} defaultMonth={selected ?? first}
        fromDate={first} toYear={2200} disabled={{ before: first }} initialFocus
        onSelect={date => {
          if (date) onPick(format(date, 'yyyy-MM-dd'));
          setOpen(false);
        }} />
    </PopoverContent>
  </Popover>;
}

function Summary({ title, children }: { title: string; children?: React.ReactNode }) {
  return <summary className="flex cursor-pointer list-none items-center gap-2 [&::-webkit-details-marker]:hidden">
    <span className="mr-auto font-medium">{title}</span>
    {children}
    <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" />
  </summary>;
}

function Basis({ basis, settings, update }: SettingsProps & { basis: ProjectionBasis }) {
  const { count, averageHours, averageIncome, weeks } = basis;
  const goal = settings.goalHours;
  const percentage = goal > 0 ? Math.round(100 * averageHours / goal) : 0;
  return <Card className={panel}>
    <details className="group">
      <Summary title="Weekgemiddelde">
        {count > 0 && <span className="text-sm">{number.format(averageHours)} / {number.format(goal)} u</span>}
      </Summary>
      <div className="mt-3 space-y-3">
        <div className="flex items-end gap-3">
          <Amount label="Doel (uur per week)" max={120} value={goal} onChange={goalHours => update({ goalHours })} />
          <label className="flex min-h-10 shrink-0 items-center gap-2 text-sm">
            <input type="checkbox" className="h-4 w-4 accent-primary" checked={basis.usingGoal} disabled={!count}
              onChange={e => update({ useGoal: e.target.checked })} />Reken met doel
          </label>
        </div>
        <p className={muted}>Standaard tellen weekfacturen en vijf ingevulde werkdagen mee. Vink korte weken zelf aan of uit. Bedragen zijn inclusief km-vergoeding, zonder btw en materialen.</p>
        <div className="max-h-64 divide-y overflow-y-auto">
          {weeks.map(week => <label key={week.start} className="flex items-center gap-3 py-2 text-sm">
            <input type="checkbox" className="h-4 w-4 shrink-0 accent-primary" checked={week.included} onChange={e => {
              const overrides = { ...settings.weeks };
              if (e.target.checked === week.complete) delete overrides[week.start];
              else overrides[week.start] = e.target.checked ? 'include' : 'exclude';
              update({ weeks: overrides });
            }} />
            <span className="mr-auto">{full(week.start)}
              <span className={cn(muted, 'block')}>{week.number ? 'Factuur ' + week.number : week.complete ? 'Urenregistratie' : 'Onvolledige week'}</span>
            </span>
            <span>{number.format(week.hours)} u</span><span>{money.format(week.income)}</span>
          </label>)}
        </div>
      </div>
    </details>
    {count > 0 && <>
      {goal > 0 && <div className="h-2 overflow-hidden rounded-full bg-muted" role="meter" aria-label="Gemiddelde uren als deel van het doel"
        aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(percentage, 100)}>
        <div className="h-full rounded-full bg-primary" style={{ width: Math.min(percentage, 100) + '%' }} />
      </div>}
      <p className={cn(muted, 'flex justify-between gap-2')}>
        <span>{money.format(averageIncome)} per week · {count} {count === 1 ? 'week' : 'weken'}</span>
        {goal > 0 && <span>{percentage}% van doel</span>}
      </p>
    </>}
    {basis.usingGoal && <p className={muted}>{count ? 'Je rekent met het urendoel, het huidige tarief en de gemiddelde kilometers.' : 'Controleer je weken of pas je urendoel aan.'}</p>}
  </Card>;
}

function Bars({ points, active, withJobs, onSelect }: {
  points: Milestone[]; active: string; withJobs: boolean; onSelect: (date: string) => void;
}) {
  // Houd de schaal gelijk bij wisselen tussen beide scenario’s. Tekorten staan links van nul.
  const values = points.flatMap(p => [p.base.balance, p.combined.balance]);
  const min = Math.min(0, ...values);
  const range = Math.max(0, ...values) - min || 1;
  const columns = 'grid grid-cols-[auto_1fr_1fr] items-center gap-x-1 px-2 text-right text-xs sm:text-sm';
  return <div className="space-y-1">
    <div className={cn(columns, 'text-muted-foreground')}>
      <span>Datum</span><span>Aannemer</span><span>Na kosten</span>
    </div>
    {points.map(point => {
      const result = withJobs ? point.combined : point.base;
      const amount = result.balance;
      const gain = Math.max(0, amount - Math.max(0, point.base.balance));
      return <button key={point.date} type="button" aria-pressed={point.date === active} onClick={() => onSelect(point.date)}
        className={cn(columns, 'min-h-12 w-full gap-y-1.5 rounded-lg border py-2',
          active === point.date ? 'border-primary/60 bg-primary/5' : 'border-transparent hover:bg-muted')}>
        <span className="text-left">{short(point.date)}<span className="sr-only"> {point.date.slice(0, 4)}</span></span>
        <span className="text-muted-foreground">{money.format(result.contractor)}</span>
        <span className={cn('font-medium', amount < 0 && 'text-rose-500')}>{money.format(amount)}</span>
        <span className="relative col-span-3 h-2 rounded-full bg-muted" aria-hidden>
          <span className={cn('absolute top-0 h-full overflow-hidden rounded-full transition-all', amount < 0 ? 'bg-rose-500' : 'bg-emerald-500')}
            style={{ left: (Math.min(0, amount) - min) / range * 100 + '%', width: Math.abs(amount) / range * 100 + '%' }}>
            {gain > 0 && <span className="absolute right-0 top-0 h-full bg-sky-500" style={{ width: gain / amount * 100 + '%' }} />}
          </span>
          {min < 0 && <span className="absolute -top-0.5 h-3 w-px bg-foreground/60" style={{ left: -min / range * 100 + '%' }} />}
        </span>
      </button>;
    })}
  </div>;
}

function Breakdown({ result }: { result: ProjectionResult }) {
  const rows = [
    ['Aannemer incl. km', result.contractor],
    ['Eigen klussen (' + result.jobCount + ')', result.jobs],
    ['Maandlasten × ' + result.months, -result.fixed],
    ['Hotelnachten × ' + result.nights, -result.hotel],
    ['Duitsland × ' + result.trips, -result.germany],
  ] as const;
  return <dl className="space-y-1.5 border-t pt-3 text-sm">
    {rows.map(([label, amount]) => <div key={label} className="flex justify-between gap-2">
      <dt className="text-muted-foreground">{label}</dt><dd>{money.format(amount || 0)}</dd>
    </div>)}
  </dl>;
}

function OwnJobs({ settings, update, today, onEnable }: SettingsProps & { today: string; onEnable: () => void }) {
  const { jobs } = settings;
  const saturday = addDays(mondayOf(today), 5);
  const next = saturday > today ? saturday : addDays(saturday, 7);
  function add(weekend: boolean) {
    const job: SideJob = {
      id: crypto.randomUUID(), name: weekend ? 'Weekendklus' : '', enabled: true,
      amount: weekend ? 1700 : 0, start: weekend ? next : addDays(today, 1),
      days: weekend ? 2 : 1, repeatWeeks: 0,
    };
    update({ jobs: [...jobs, job] });
    onEnable();
  }
  function change(job: SideJob, patch: Partial<SideJob>) {
    update({ jobs: jobs.map(item => item.id === job.id ? { ...item, ...patch } : item) });
    if (patch.enabled) onEnable();
  }
  return <Card className={panel}>
    <div className="flex items-center justify-between gap-2">
      <h3 className="font-medium">Eigen klussen</h3>
      <Button type="button" size="sm" variant="outline" disabled={jobs.length >= 100} onClick={() => add(false)}><Plus />Klus</Button>
    </div>
    {!jobs.length && <Button type="button" variant="outline" className="h-auto w-full whitespace-normal py-2" onClick={() => add(true)}>
      <Plus />Weekend {short(next)} – {short(addDays(next, 1))} · {money.format(1700)}
    </Button>}
    {jobs.map(job => <div key={job.id} className="space-y-2 border-t pt-3">
      <div className="flex items-center gap-2">
        <input aria-label="Klus meetellen" type="checkbox" className="h-5 w-5 shrink-0 accent-primary"
          checked={job.enabled} onChange={e => change(job, { enabled: e.target.checked })} />
        <Input aria-label="Klusnaam" placeholder="Naam klus" maxLength={100} value={job.name}
          onChange={e => change(job, { name: e.target.value })} />
        <Button type="button" aria-label="Klus verwijderen" variant="ghost" size="icon" className="shrink-0"
          onClick={() => update({ jobs: jobs.filter(item => item.id !== job.id) })}><Trash2 /></Button>
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <div className="min-w-0 space-y-1"><span className={muted}>Begindatum</span>
          <PickDay label="Begindatum" min="1900-01-01" value={job.start} onPick={start => change(job, { start })} />
        </div>
        <label className="min-w-0 space-y-1"><span className={muted}>Duur</span>
          <select className="h-10 w-full rounded-lg border border-input bg-background px-2 text-sm" value={job.days}
            onChange={e => change(job, { days: Number(e.target.value) })}>
            {[1, 2, 3, 4, 5, 6, 7].map(n => <option key={n} value={n}>{n} {n === 1 ? 'dag' : 'dagen'}</option>)}
          </select>
        </label>
        <Amount label="Opbrengst (€)" value={job.amount} onChange={amount => change(job, { amount })} />
        <label className="min-w-0 space-y-1"><span className={muted}>Herhalen</span>
          <select className="h-10 w-full rounded-lg border border-input bg-background px-2 text-sm" value={job.repeatWeeks}
            onChange={e => change(job, { repeatWeeks: Number(e.target.value) })}>
            <option value={0}>Eenmalig</option>
            {[1, 2, 3, 4].map(n => <option key={n} value={n}>{n === 1 ? 'Elke week' : 'Elke ' + n + ' weken'}</option>)}
          </select>
        </label>
      </div>
      {!job.repeatWeeks && addDays(job.start, job.days - 1) <= today && <p className={muted}>Afgelopen, telt niet meer mee.</p>}
    </div>)}
    <p className={muted}>Vul per klus in wat je na directe kosten overhoudt, excl. btw en vóór IB. Het bedrag telt één keer bij afronding. Een klus vervangt overlappende werkdagen of de Duitslandrit van dat weekend.</p>
  </Card>;
}

function Costs({ settings, update, today }: SettingsProps & { today: string }) {
  const { monthly, daysOff } = settings;
  return <Card className={panel}>
    <details className="group">
      <Summary title="Kosten"><span className={muted}>{money.format(monthlyCosts(settings))} p/m vast</span></Summary>
      <div className="mt-3 space-y-3">
        <p className={muted}>Maandbudget op elke eerste van de maand (€)</p>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {(Object.keys(monthlyLabels) as (keyof typeof monthly)[]).map(key =>
            <Amount key={key} label={monthlyLabels[key]} value={monthly[key]}
              onChange={amount => update({ monthly: { ...monthly, [key]: amount } })} />)}
        </div>
        <div className="grid grid-cols-2 gap-2 border-t pt-2">
          <Amount label="Hotel per nacht (€)" value={settings.hotel} onChange={hotel => update({ hotel })} />
          <Amount label="Duitsland per rit (€)" value={settings.germany} onChange={germany => update({ germany })} />
        </div>
        <p className={muted}>Hotel van zondag- t/m donderdagnacht. Elke vrijdag één retour Duitsland. Zet een bedrag op 0 om die kosten uit te zetten.</p>
      </div>
    </details>
    <details className="group border-t pt-3">
      <Summary title="Vrije dagen"><span className={muted}>{daysOff.filter(day => day > today).length} gepland</span></Summary>
      <p className={cn(muted, 'mt-2')}>Maandag t/m vrijdag tellen mee, ook op feestdagen. Voeg hier dagen zonder aannemerswerk toe. De kosten lopen door.</p>
      <div className="mt-2">
        <PickDay label="Vrije dag toevoegen" min={addDays(today, 1)} disabled={daysOff.length >= 366}
          onPick={day => update({ daysOff: [...new Set([...daysOff, day])].sort() })} />
      </div>
      <div className="mt-2 flex flex-wrap gap-2">
        {daysOff.map(day => <Button type="button" key={day} size="sm" variant="outline" aria-label={'Verwijder ' + full(day)}
          onClick={() => update({ daysOff: daysOff.filter(item => item !== day) })}>{full(day)}<X /></Button>)}
      </div>
    </details>
  </Card>;
}

interface Props {
  data: ContractorState;
  invoices: Record<string, WeekInvoice>;
  today: string;
  onChange: (settings: ProjectionSettings) => void;
}

export function ContractorProjection({ data, invoices, today, onChange }: Props): React.ReactElement {
  const settings = data.projection ?? defaultProjection();
  const update: Update = patch => onChange({ ...settings, ...patch });
  const dates = projectionDates(today);
  const custom = settings.target && settings.target > today ? settings.target : '';
  const [selected, setSelected] = useState(custom || dates[0]);
  const [withJobs, setWithJobs] = useState(true);
  const basis = projectionBasis(data, invoices, today, settings);
  const points = projectContractor(today, custom ? [...dates, custom] : dates, basis, settings);
  const point = points.find(p => p.date === selected) ?? points[0];
  const result = withJobs ? point.combined : point.base;
  const effect = point.combined.balance - point.base.balance;
  const hasJobs = settings.jobs.some(job => job.enabled);

  return <div className="space-y-4 tabular-nums">
    <Card className={panel}>
      <div className="flex flex-wrap items-center justify-between gap-1">
        <h2 className="font-medium">Over op {full(point.date)}</h2>
        <span className={muted}>Na kosten · vóór IB</span>
      </div>
      <div aria-live="polite">
        <p className={cn('text-3xl font-semibold tracking-tight', result.balance < 0 ? 'text-rose-500' : 'text-emerald-700 dark:text-emerald-400')}>
          {money.format(result.balance)}
        </p>
        <p className={cn(muted, 'mt-1')}>{result.workdays} werkdagen · {number.format(result.hours)} u bij de aannemer</p>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-1 rounded-lg bg-muted px-3 py-2 text-xs">
        <span>{basis.usingGoal ? 'Urendoel' : 'Gemiddelde'} · {number.format(basis.hours)} u/week</span>
        <span>{money.format(basis.income)}/week</span>
      </div>
      {!basis.count && <p className={muted}>Nog geen volledige week. Raming op basis van je urendoel, zonder km-vergoeding.</p>}
      {hasJobs && <div className="space-y-2">
        <div className="grid grid-cols-2 rounded-lg bg-muted p-1 text-xs">
          {['Alleen aannemer', 'Met eigen klussen'].map((label, i) =>
            <button type="button" key={label} aria-pressed={withJobs === Boolean(i)} onClick={() => setWithJobs(Boolean(i))}
              className={cn('min-h-9 rounded-md px-1', withJobs === Boolean(i) && 'bg-background font-medium shadow-sm')}>{label}</button>)}
        </div>
        <p className={cn(muted, 'flex items-center gap-1.5')}>
          {withJobs && effect > 0 && <span className="h-2 w-2 rounded-full bg-sky-500" />}
          Effect eigen klussen <strong className="text-foreground">{effect > 0 ? '+' : ''}{money.format(effect)}</strong>
        </p>
      </div>}
      <Bars points={points} active={point.date} withJobs={withJobs} onSelect={setSelected} />
      <div className="flex items-center gap-2">
        <PickDay label="Eigen peildatum" min={addDays(today, 1)} value={custom}
          onPick={target => { update({ target }); setSelected(target); }} />
        {custom && <Button type="button" variant="ghost" size="icon" className="shrink-0" aria-label="Eigen peildatum wissen"
          onClick={() => { update({ target: null }); setSelected(dates[0]); }}><X /></Button>}
      </div>
      <Breakdown result={result} />
      <p className={muted}>Vanaf {full(addDays(today, 1))} tot de ochtend van {full(point.date)}, na afschrijving op de eerste. Zonder beginsaldo. Inkomen telt op de werkdatum.</p>
    </Card>
    <Basis basis={basis} settings={settings} update={update} />
    <OwnJobs settings={settings} update={update} today={today} onEnable={() => setWithJobs(true)} />
    <Costs settings={settings} update={update} today={today} />
  </div>;
}
