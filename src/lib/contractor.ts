import { z } from 'zod';

const text = (max: number) => z.string().max(max);
const id = z.string().uuid();
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(v => {
  const d = new Date(v + 'T12:00:00Z');
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === v;
}, 'Ongeldige datum');
const clock = z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/).or(z.literal(''));
const coord = z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) }).nullable();
const moneyRate = z.number().min(0).max(1000);
export const contractorProfileSchema = z.object({
  name: text(200), address: text(200), postcode: text(20), city: text(100),
  kvk: text(30), vatNumber: text(40), email: text(200),
  rate: moneyRate, kmRate: moneyRate, vatMode: z.enum(['reverse', '21']),
  originAddress: text(300), originCoords: coord,
  fixedTravel: z.boolean().optional(),
});
export const contractorProjectSchema = z.object({
  id, name: text(120), address: text(300), coords: coord, active: z.boolean(),
  description: text(300).optional(),
});
export const contractorMaterialSchema = z.object({
  id, projectId: id,
  name: z.string().trim().min(1, 'Vul de materiaalnaam in.').max(200),
  description: text(300), supplier: text(120), unit: z.string().trim().min(1).max(24),
  quantity: z.number().positive().max(100000).nullable(),
  priceExcl: z.number().min(0).max(100000).nullable(),
  charge: z.boolean(),
}).refine(row => !row.charge || (row.quantity !== null && row.priceExcl !== null), 'Vul aantal en prijs in voor doorberekende materialen.');
export type ContractorMaterial = z.infer<typeof contractorMaterialSchema>;
export const contractorDaySchema = z.object({
  date, projectIds: z.array(id).max(20).refine(ids => new Set(ids).size === ids.length),
  start: clock, end: clock, breakMinutes: z.number().int().min(0).max(1440),
  hours: z.number().min(0).max(24), kmOut: z.number().min(0).max(2000),
  kmDay: z.number().min(0).max(2000), kmBack: z.number().min(0).max(2000),
  note: text(300), source: z.enum(['manual', 'gps', 'gps_auto']),
  gpsManual: z.boolean().optional(),
  confirmedShortVisits: z.array(z.object({ projectId: id, startAt: z.string().datetime(), endAt: z.string().datetime() })).max(20).optional(),
  kmManual: z.boolean().optional(),
  startKind: z.enum(['contractor', 'own', 'off']).optional(),
  startTime: clock.optional(),
  startAnsweredAt: text(40).optional(),
  reviewedAt: text(40).optional(),
  reviewedDayKey: text(20000).optional(),
  reviewedGpsKey: text(20000).optional(),
  projectHours: z.record(id, z.number().min(0).max(24)).optional(),
  materials: z.array(contractorMaterialSchema).max(100).optional(),
}).refine(v => !v.start || !v.end || v.end > v.start, 'Eindtijd moet na de begintijd liggen')
  .superRefine((day, ctx) => {
    const issue = projectHoursIssue(day);
    if (issue) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['projectHours'], message: issue });
    const materials = day.materials || [];
    if (new Set(materials.map(row => row.id)).size !== materials.length) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['materials'], message: 'Dubbele materiaalregels.' });
    }
  });
export const contractorTaskSchema = z.object({
  id, projectId: id, text: z.string().trim().min(1, 'Vul de klus- of materiaalregel in.').max(300), done: z.boolean(), date,
});
export const contractorBriefingSchema = z.object({
  id, projectId: id, summary: text(240), date,
});
const budget = z.number().min(0).max(1_000_000);
const projectionDate = date.refine(d => d >= '1900-01-01' && d <= '2200-12-31', 'Controleer het jaartal.');
const sideJobSchema = z.object({
  id, name: text(100), start: projectionDate, days: z.number().int().min(1).max(7),
  amount: budget, repeatWeeks: z.number().int().min(0).max(52), enabled: z.boolean(),
});
export const contractorProjectionSchema = z.object({
  target: projectionDate.nullable(),
  goalHours: z.number().min(0).max(120),
  useGoal: z.boolean(),
  weeks: z.record(date, z.enum(['include', 'exclude'])),
  daysOff: z.array(projectionDate).max(366),
  monthly: z.object({
    lease: budget, storage: budget, phone: budget, subscriptions: budget,
    accountant: budget, food: budget, transport: budget, other: budget,
  }),
  hotel: budget, germany: budget,
  jobs: z.array(sideJobSchema).max(100).refine(rows => new Set(rows.map(row => row.id)).size === rows.length),
});
export type ProjectionSettings = z.infer<typeof contractorProjectionSchema>;
export type SideJob = z.infer<typeof sideJobSchema>;

export const contractorStateSchema = z.object({
  projection: contractorProjectionSchema.optional(),
  profile: contractorProfileSchema,
  projects: z.array(contractorProjectSchema).max(80),
  days: z.array(contractorDaySchema).max(1000),
  tasks: z.array(contractorTaskSchema).max(600),
  shopping: z.array(contractorTaskSchema).max(600).optional(),
  unassignedWork: z.array(z.object({
    id, date, projectHint: text(300),
    tasks: z.array(z.string().trim().min(1).max(300)).max(60),
    materials: z.array(z.string().trim().min(1).max(300)).max(60),
  })).max(80).optional(),
  briefings: z.array(contractorBriefingSchema).max(150),
}).superRefine((value, ctx) => {
  const projectIds = new Set(value.projects.map(p => p.id));
  const distinct = (values: string[]) => new Set(values).size === values.length;
  if (!distinct(value.projects.map(p => p.id)) || !distinct(value.days.map(d => d.date))
      || !distinct(value.tasks.map(t => t.id)) || !distinct((value.shopping || []).map(t => t.id)) || !distinct(value.briefings.map(b => b.id))
      || !distinct((value.unassignedWork || []).map(row => row.id))) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Dubbele records.' });
  }
  if (value.days.some(d => d.projectIds.some(p => !projectIds.has(p)) || (d.materials || []).some(row => !projectIds.has(row.projectId)))
      || value.tasks.some(t => !projectIds.has(t.projectId))
      || (value.shopping || []).some(t => !projectIds.has(t.projectId))
      || value.briefings.some(b => !projectIds.has(b.projectId))) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Project ontbreekt.' });
  }
});
export type ContractorState = z.infer<typeof contractorStateSchema>;
export type ContractorProfile = z.infer<typeof contractorProfileSchema>;
export type ContractorProject = z.infer<typeof contractorProjectSchema>;
export type ContractorDay = z.infer<typeof contractorDaySchema>;
export type ContractorCoords = NonNullable<ContractorProject['coords']>;
export type ContractorTask = z.infer<typeof contractorTaskSchema>;
export type WeekInvoice = { id: string; number: string; hours: number; km: number; materials?: number; subtotal: number; vat: number; total: number };
export type ContractorIssuer = { name: string; address: string; postcode: string; city: string; kvk: string; vatNumber: string; iban: string; email: string };
export type ContractorInvoice = {
  week: string; end: string; profile: ContractorProfile; issuer: ContractorIssuer;
  days: ContractorDay[]; hours: number; km: number; labor: number; travel: number; materials?: number;
  materialProjectNames?: Record<string, string>;
  projectDetails?: Record<string, { name: string; address: string }>;
  subtotal: number; vat: number; total: number; issueDate: string; dueDate: string;
};

export function emptyContractor(): ContractorState {
  return { profile: { name: '', address: '', postcode: '', city: '', kvk: '', vatNumber: '', email: '',
    rate: 60, kmRate: 0.4, vatMode: 'reverse', originAddress: '', originCoords: null },
    projects: [], days: [], tasks: [], briefings: [] };
}
export function emptyDay(value: string): ContractorDay {
  return { date: value, projectIds: [], start: '', end: '', breakMinutes: 0, hours: 0,
    kmOut: 0, kmDay: 0, kmBack: 0, note: '', source: 'manual' };
}
export const todayAmsterdam = () => new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Europe/Amsterdam', year: 'numeric', month: '2-digit', day: '2-digit',
}).format(new Date());
export function addDays(value: string, count: number): string {
  const d = new Date(value + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + count);
  return d.toISOString().slice(0, 10);
}
export function mondayOf(value: string): string {
  const d = new Date(value + 'T12:00:00Z');
  return addDays(value, -((d.getUTCDay() + 6) % 7));
}
export function weekDays(week: string): string[] {
  return Array.from({ length: 7 }, (_, i) => addDays(week, i));
}
export function amsterdamDayRange(value: string): { from: string; to: string } {
  const midnight = (v: string) => {
    const utc = new Date(v + 'T00:00:00Z');
    const offset = new Intl.DateTimeFormat('en-US', { timeZone: 'Europe/Amsterdam', timeZoneName: 'longOffset' })
      .formatToParts(utc).find(p => p.type === 'timeZoneName')?.value || 'GMT+01:00';
    const match = offset.match(/GMT([+-])(\d{2}):(\d{2})/);
    const minutes = match ? (match[1] === '+' ? 1 : -1) * (Number(match[2]) * 60 + Number(match[3])) : 60;
    return new Date(utc.getTime() - minutes * 60_000).toISOString();
  };
  return { from: midnight(value), to: midnight(addDays(value, 1)) };
}
const round = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
export function hoursFromTimes(start: string, end: string, breaks: number): number {
  if (!start || !end || start >= end) return 0;
  const minutes = (s: string) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3));
  return round(Math.max(0, minutes(end) - minutes(start) - breaks) / 60);
}
// A missing allocation is valid for older days; never invent their project split.
export function projectHoursTotal(hours: Record<string, number>): number {
  return round(Object.values(hours).reduce((sum, h) => sum + h, 0));
}
export function projectHoursIssue(day: { projectIds: string[]; hours: number; projectHours?: Record<string, number> }): string | null {
  if (day.projectHours === undefined) return null;
  const keys = Object.keys(day.projectHours);
  if (!day.projectIds.length || keys.length !== day.projectIds.length ||
      day.projectIds.some(projectId => !Object.prototype.hasOwnProperty.call(day.projectHours, projectId))) {
    return 'Vul de uren van ieder geselecteerd project in.';
  }
  if (Math.abs(projectHoursTotal(day.projectHours) - round(day.hours)) > 0.00001) {
    return 'De uren per project moeten samen gelijk zijn aan de factureerbare daguren.';
  }
  return null;
}
// Largest-remainder allocation in hundredths of an hour: exact sum, no rounding drift.
// Weights are measured GPS durations (including the gap before the next project).
export function distributeProjectHours(projectIds: string[], weights: Record<string, number>, total: number): Record<string, number> {
  const cents = Math.round(Math.max(0, Math.min(24, total)) * 100);
  const sum = projectIds.reduce((n, projectId) => n + Math.max(0, weights[projectId] || 0), 0);
  if (!projectIds.length || (sum === 0 && cents > 0)) return {};
  const shares = projectIds.map((projectId, index) => {
    const exact = sum ? Math.max(0, weights[projectId] || 0) / sum * cents : 0;
    return { projectId, index, cents: Math.floor(exact), fraction: exact - Math.floor(exact) };
  });
  const remainder = cents - shares.reduce((n, share) => n + share.cents, 0);
  const ranked = [...shares].sort((a, b) => b.fraction - a.fraction || a.index - b.index);
  for (let i = 0; i < remainder; i++) ranked[i % ranked.length].cents++;
  return Object.fromEntries(shares.map(share => [share.projectId, share.cents / 100]));
}
export function dayKm(day: ContractorDay): number { return round(day.kmOut + day.kmDay + day.kmBack); }
export function materialLineTotal(row: ContractorMaterial): number {
  return row.charge && row.quantity !== null && row.priceExcl !== null ? round(row.quantity * row.priceExcl) : 0;
}
export function weekTotals(days: ContractorDay[], profile: Pick<ContractorProfile, 'rate' | 'kmRate' | 'vatMode'>) {
  const hours = round(days.reduce((n, d) => n + d.hours, 0));
  const km = round(days.reduce((n, d) => n + dayKm(d), 0));
  const labor = round(hours * profile.rate);
  const travel = round(km * profile.kmRate);
  const materials = round(days.reduce((sum, day) => sum + (day.materials || []).reduce((n, row) => n + materialLineTotal(row), 0), 0));
  const subtotal = round(labor + travel + materials);
  const vat = profile.vatMode === 'reverse' ? 0 : round(subtotal * 0.21);
  return { hours, km, labor, travel, materials, subtotal, vat, total: round(subtotal + vat) };
}
export function daysForWeek(data: ContractorState, week: string): ContractorDay[] {
  const dates = new Set(weekDays(week));
  return data.days.filter(d => dates.has(d.date)).sort((a, b) => a.date.localeCompare(b.date));
}
export function mapsRoute(address: string): string {
  return 'https://www.google.com/maps/dir/?api=1&travelmode=driving&destination=' + encodeURIComponent(address);
}

export type GpsPoint = { latitude: number; longitude: number; recorded_at: string; speed_kmh?: number | null; accuracy_m?: number | null };
export type GpsSuggestion = {
  start: string; end: string; hours: number; projectIds: string[]; projectHours: Record<string, number>;
  firstArrival?: string; outboundStartUncertain?: boolean;
  workMinutes?: number; ownClientMinutes?: number;
  ownVisits?: Array<{ name: string; start: string; end: string }>;
  visits?: Array<{ projectId: string; startAt: string; endAt: string }>;
  kmOut: number | null; kmDay: number; kmBack: number | null; warnings: string[];
};
function distance(a: ContractorCoords, b: ContractorCoords): number {
  const rad = Math.PI / 180;
  const h = Math.sin((b.lat - a.lat) * rad / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad)
    * Math.sin((b.lng - a.lng) * rad / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(Math.min(1, h)));
}
export function estimateContractorGps(points: GpsPoint[], projects: ContractorProject[], origin: ContractorCoords | null): GpsSuggestion | null {
  const p = points.filter(v => Number.isFinite(v.latitude) && Math.abs(v.latitude) <= 90
    && Number.isFinite(v.longitude) && Math.abs(v.longitude) <= 180
    && Number.isFinite(Date.parse(v.recorded_at)) && (v.accuracy_m == null || v.accuracy_m <= 150))
    .sort((a, b) => Date.parse(a.recorded_at) - Date.parse(b.recorded_at))
    .filter((v, i, all) => i === 0 || Date.parse(v.recorded_at) > Date.parse(all[i - 1].recorded_at));
  const pointCoords = (v: GpsPoint) => ({ lat: v.latitude, lng: v.longitude });
  const timestamp = (i: number) => Date.parse(p[i].recorded_at);
  const stationary = (v: GpsPoint) => v.speed_kmh == null || v.speed_kmh <= 7;
  const labels = p.map(v => {
    if (!stationary(v)) return '';
    const nearby = projects.filter(project => project.active && project.coords
      && distance(pointCoords(v), project.coords) <= 0.15);
    if (nearby.length === 1) return nearby[0].id;
    if (nearby.length > 1) return ''; // ambiguous addresses need manual selection
    return origin && distance(pointCoords(v), origin) <= 0.15 ? 'origin' : '';
  });
  const stays: { label: string; first: number; last: number }[] = [];
  for (let i = 0; i < p.length;) {
    const label = labels[i]; let j = i;
    if (label) {
      while (j + 1 < p.length && labels[j + 1] === label && timestamp(j + 1) - timestamp(j) <= 45 * 60_000) j++;
      if (j > i && timestamp(j) - timestamp(i) >= 5 * 60_000) stays.push({ label, first: i, last: j });
    }
    i = j + 1;
  }
  const work = stays.filter(s => s.label !== 'origin');
  if (!work.length) return null;
  const first = work[0].first, last = work[work.length - 1].last;
  const warnings = ['GPS-schatting: controleer vertrek, aankomst, pauzes, privéritten en kilometers.'];
  if (last === p.length - 1) warnings.push('Geen vertrek na het laatste project gevonden; de eindtijd kan onvolledig zijn.');
  if (work.some((s, i) => i > 0 && timestamp(s.first) - timestamp(work[i - 1].last) > 90 * 60_000)) warnings.push('Lange tijd tussen projectstops; controleer of dit volledig werktijd was.');
  let skipped = false;
  const routeKm = (from: number, to: number) => {
    let km = 0;
    for (let i = from + 1; i <= to; i++) {
      const dt = (timestamp(i) - timestamp(i - 1)) / 3600_000;
      const d = distance(pointCoords(p[i - 1]), pointCoords(p[i]));
      if (dt <= 0 || dt > 0.25 || d / dt > 180) { skipped = true; continue; }
      if (d >= 0.06) km += d;
    }
    return round(km);
  };
  const morning = stays.filter(s => s.label === 'origin' && s.last < first).pop();
  const evening = stays.find(s => s.label === 'origin' && s.first > last);
  const kmOut = morning ? routeKm(morning.last, first) : null;
  const kmDay = routeKm(first, last);
  const kmBack = evening ? routeKm(last, evening.first) : null;
  if (kmOut === null || kmBack === null) warnings.push('Vertrek-/terugrit niet volledig herkend: vul die kilometers handmatig in of gebruik de routeberekening.');
  if (skipped) warnings.push('GPS-punten ontbreken of springen; de kilometers kunnen te laag zijn.');
  const localClock = (i: number) => new Intl.DateTimeFormat('nl-NL', { timeZone: 'Europe/Amsterdam', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(timestamp(i)));
  const projectIds = [...new Set(work.map(s => s.label))];
  const weights: Record<string, number> = {};
  // All time between the first and last work stop is already billable in this
  // module. Assign inter-project travel/gaps to the preceding project once.
  work.forEach((stay, index) => {
    const until = index + 1 < work.length ? work[index + 1].first : last;
    weights[stay.label] = (weights[stay.label] || 0) + timestamp(until) - timestamp(stay.first);
  });
  const start = localClock(first), end = localClock(last);
  const projectHours = distributeProjectHours(projectIds, weights, hoursFromTimes(start, end, 0));
  return { start, end, hours: round((timestamp(last) - timestamp(first)) / 3600_000),
    projectIds, projectHours, kmOut, kmDay, kmBack, warnings };
}
