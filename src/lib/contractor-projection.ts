import {
  addDays, mondayOf, weekTotals, type ContractorDay, type ContractorState,
  type ProjectionSettings, type SideJob, type WeekInvoice,
} from './contractor';

const cents = (euros: number) => Math.round((euros + Number.EPSILON) * 100);
const weekday = (date: string) => new Date(date + 'T12:00:00Z').getUTCDay();
const isWorkday = (date: string) => weekday(date) >= 1 && weekday(date) <= 5;

export function defaultProjection(): ProjectionSettings {
  return {
    target: null, goalHours: 50, useGoal: false, weeks: {}, daysOff: [], jobs: [],
    monthly: {
      lease: 1500, storage: 330, phone: 100, subscriptions: 103,
      accountant: 45, food: 600, transport: 100, other: 0,
    },
    hotel: 65, germany: 114,
  };
}

export function projectionDates(today: string): string[] {
  const d = new Date(today + 'T12:00:00Z');
  const month = (offset: number, day: number) =>
    new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + offset, day)).toISOString().slice(0, 10);
  // Zes kalendermaanden verder, zo nodig op de laatste dag van de maand.
  const day = Math.min(d.getUTCDate(), Number(month(7, 0).slice(-2)));
  return [month(1, 1), month(2, 1), month(3, 1), month(6, day)];
}

interface WorkWeek {
  start: string;
  number?: string;
  hours: number;
  km: number;
  income: number;
  complete: boolean;
  included: boolean;
}

export interface ProjectionBasis {
  weeks: WorkWeek[];
  count: number;
  averageHours: number;
  averageIncome: number;
  usingGoal: boolean;
  hours: number;
  income: number;
}

export function projectionBasis(
  data: ContractorState, invoices: Record<string, WeekInvoice>, today: string, settings: ProjectionSettings,
): ProjectionBasis {
  const groups = new Map<string, ContractorDay[]>();
  for (const day of data.days) {
    if (day.date > today) continue;
    const week = mondayOf(day.date);
    if (!groups.has(week)) groups.set(week, []);
    groups.get(week)!.push(day);
  }
  const starts = new Set([...groups.keys(), ...Object.keys(invoices).filter(week => week <= today)]);
  const weeks: WorkWeek[] = [];
  for (const start of [...starts].sort().reverse()) {
    const days = groups.get(start) || [];
    const invoice = invoices[start];
    // De weekfactuur vervangt de registratie, ook na een tariefwijziging.
    const totals = invoice ?? weekTotals(days, data.profile);
    if (totals.hours <= 0) continue;
    const complete = !!invoice || days.filter(day => day.hours > 0 && isWorkday(day.date)).length === 5;
    const override = settings.weeks[start];
    weeks.push({
      start, number: invoice?.number, hours: totals.hours, km: totals.km,
      income: cents(totals.subtotal) - cents(totals.materials ?? 0),
      complete, included: override ? override === 'include' : complete,
    });
  }
  const included = weeks.filter(week => week.included);
  const count = included.length;
  const mean = (key: 'hours' | 'income' | 'km') =>
    count ? included.reduce((sum, week) => sum + week[key], 0) / count : 0;
  const averageHours = mean('hours');
  const averageIncome = mean('income') / 100;
  const usingGoal = !count || settings.useGoal;
  return {
    weeks: weeks.map(week => ({ ...week, income: week.income / 100 })),
    count, averageHours, averageIncome, usingGoal,
    hours: usingGoal ? settings.goalHours : averageHours,
    income: usingGoal
      ? settings.goalHours * data.profile.rate + (settings.goalHours ? mean('km') * data.profile.kmRate : 0)
      : averageIncome,
  };
}

export function monthlyCosts(settings: ProjectionSettings): number {
  return Object.values(settings.monthly).reduce((sum, amount) => sum + cents(amount), 0) / 100;
}

export interface ProjectionResult {
  workdays: number;
  hours: number;
  contractor: number;
  jobs: number;
  jobCount: number;
  months: number;
  fixed: number;
  nights: number;
  hotel: number;
  trips: number;
  germany: number;
  balance: number;
}

export interface Milestone {
  date: string;
  base: ProjectionResult;
  combined: ProjectionResult;
}

function jobCalendar(jobs: SideJob[], from: string, until: string) {
  const occupied = new Set<string>();
  const completed = new Map<string, number[]>();
  for (const job of jobs) {
    if (!job.enabled) continue;
    const step = job.repeatWeeks * 7;
    let start = job.start;
    if (step && start < from) {
      const elapsed = (Date.parse(from) - Date.parse(start)) / 86400000;
      start = addDays(start, Math.floor(elapsed / step) * step);
    }
    while (start <= until) {
      const end = addDays(start, job.days - 1);
      for (let i = 0; i < job.days; i++) occupied.add(addDays(start, i));
      completed.set(end, [...(completed.get(end) || []), cents(job.amount)]);
      if (!step) break;
      start = addDays(start, step);
    }
  }
  return { occupied, completed };
}

// Peilmoment: begin van de dag, direct na de maandlasten. Vandaag is al verwerkt.
export function projectContractor(
  today: string, dates: string[], basis: Pick<ProjectionBasis, 'hours' | 'income'>, settings: ProjectionSettings,
): Milestone[] {
  const targets = new Set(dates.filter(date => date > today).sort());
  if (!targets.size) return [];
  const last = [...targets][targets.size - 1];
  const { occupied, completed } = jobCalendar(settings.jobs, today, addDays(last, 2));
  const daysOff = new Set(settings.daysOff);
  const monthly = cents(monthlyCosts(settings));
  let workdays = 0, replaced = 0, months = 0, nights = 0, trips = 0, skipped = 0;
  let jobCents = 0, jobCount = 0;

  function snapshot(withJobs: boolean): ProjectionResult {
    const days = workdays - (withJobs ? replaced : 0);
    const weekends = trips - (withJobs ? skipped : 0);
    // Rond pas op het peilmoment af, ook bij gebroken weekgemiddelden.
    const contractor = cents(basis.income * days / 5);
    const extra = withJobs ? jobCents : 0;
    const fixed = months * monthly;
    const hotel = nights * cents(settings.hotel);
    const germany = weekends * cents(settings.germany);
    return {
      workdays: days, hours: basis.hours * days / 5, contractor: contractor / 100,
      jobs: extra / 100, jobCount: withJobs ? jobCount : 0,
      months, fixed: fixed / 100, nights, hotel: hotel / 100, trips: weekends, germany: germany / 100,
      balance: (contractor + extra - fixed - hotel - germany) / 100,
    };
  }

  const results: Milestone[] = [];
  for (let day = addDays(today, 1); day <= last; day = addDays(day, 1)) {
    if (day.endsWith('-01')) months++;
    if (targets.has(day)) results.push({ date: day, base: snapshot(false), combined: snapshot(true) });
    const wd = weekday(day);
    if (wd >= 1 && wd <= 5 && !daysOff.has(day)) {
      workdays++;
      if (occupied.has(day)) replaced++;
    }
    if (wd <= 4) nights++; // Zondag- t/m donderdagnacht.
    if (wd === 5) {
      trips++;
      if (occupied.has(addDays(day, 1)) || occupied.has(addDays(day, 2))) skipped++;
    }
    for (const amount of completed.get(day) || []) {
      jobCents += amount;
      jobCount++;
    }
  }
  return results;
}
