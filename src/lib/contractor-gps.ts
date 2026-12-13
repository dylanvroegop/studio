import { buildGpsSessionDrafts, distanceMeters, type GpsSite } from './gps-work-sessions';
import { addDays, emptyDay, estimateContractorGps, distributeProjectHours, mondayOf,
  type ContractorDay, type ContractorProject, type ContractorState, type GpsPoint, type GpsSuggestion } from './contractor';

export interface ContractorGpsDay {
  date: string;
  checkedAt: string;
  fingerprint: string;
  pointCount: number;
  suggestion: GpsSuggestion | null;
  warnings: string[];
}

export function contractorLocationKey(data: ContractorState): string {
  return JSON.stringify([data.projects.map(p => [p.id, p.address.trim(), p.coords, p.active]), data.profile.originAddress, data.profile.originCoords]);
}

// Gebruik dezelfde bezoekherkenning als de eigen klanten; lange gaten zijn geen werktijd.
export function calculateContractorGps(points: GpsPoint[], projects: ContractorProject[], origin: ContractorState['profile']['originCoords']): GpsSuggestion | null {
  const sites: GpsSite[] = projects.filter(p => p.active && p.coords).map(p => ({
    key: p.id, address: p.address, latitude: p.coords!.lat, longitude: p.coords!.lng, quotes: [],
  }));
  const clean = points.filter(p => Number.isFinite(p.latitude) && Math.abs(p.latitude) <= 90
    && Number.isFinite(p.longitude) && Math.abs(p.longitude) <= 180 && Number.isFinite(Date.parse(p.recorded_at))
    && (p.accuracy_m == null || (p.accuracy_m >= 0 && p.accuracy_m <= 150)))
    .sort((a, b) => Date.parse(a.recorded_at) - Date.parse(b.recorded_at))
    .filter((p, i, all) => !i || p.recorded_at !== all[i - 1].recorded_at);
  let ambiguous = false;
  const workPoints = clean.filter(p => {
    const nearby = sites.filter(s => distanceMeters(p, s) <= 150);
    if (nearby.length > 1) { ambiguous = true; return false; }
    return p.speed_kmh == null || p.speed_kmh <= 7;
  }).map((p, i) => ({ ...p, id: String(i) }));
  const drafts = buildGpsSessionDrafts(workPoints, sites, []);
  if (!drafts.length) return null;
  const weights: Record<string, number> = {};
  drafts.forEach(d => { weights[d.site.key] = (weights[d.site.key] || 0) + d.onsiteMinutes + d.clientTransferMinutes; });
  const projectIds = [...new Set(drafts.map(d => d.site.key))];
  const hours = Math.round(Object.values(weights).reduce((a, b) => a + b, 0) / 60 * 100) / 100;
  const localClock = (v: string) => new Intl.DateTimeFormat('nl-NL', { timeZone: 'Europe/Amsterdam', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(v));
  const route = estimateContractorGps(clean, projects, origin);
  const warnings = ['GPS-uren zijn een meting; controleer pauzes en afwijkingen.'];
  if (ambiguous) warnings.push('Overlappende projectlocaties: dubbelzinnige GPS-punten zijn niet toegewezen.');
  const gaps = drafts.reduce((n, d) => n + d.unallocatedMinutes, 0);
  if (gaps) warnings.push(`${gaps} minuten tussen bezoeken zijn niet als werktijd gerekend.`);
  if (route?.warnings.some(w => w.includes('ontbreken of springen'))) warnings.push('GPS-punten ontbreken of springen; kilometers kunnen te laag zijn.');
  if (route?.kmOut == null || route?.kmBack == null) warnings.push('Heen-/terugkilometers niet volledig herkend; bestaande kilometers blijven behouden.');
  const last = drafts[drafts.length - 1];
  if (!clean.some(p => p.recorded_at > last.endAt && distanceMeters(p, last.site) > 150)) warnings.push('Nog geen vertrek na het laatste project herkend.');
  return { start: localClock(drafts[0].startAt), end: localClock(last.endAt), hours,
    projectIds, projectHours: distributeProjectHours(projectIds, weights, hours),
    kmOut: route?.kmOut ?? null, kmDay: route?.kmDay ?? 0, kmBack: route?.kmBack ?? null, warnings };
}

export function contractorGpsHours(suggestion: GpsSuggestion, breakMinutes: number): number {
  return Math.round(Math.max(0, suggestion.hours - breakMinutes / 60) * 100) / 100;
}

export function hasManualContractorHours(day: ContractorDay): boolean {
  return day.gpsManual === true || (day.source !== 'gps_auto' && Boolean(day.start || day.end || day.hours
    || day.breakMinutes || day.kmOut || day.kmDay || day.kmBack || day.projectHours));
}

export function mergeContractorGpsDay(existing: ContractorDay | undefined, observation: ContractorGpsDay, locked: boolean): ContractorDay | undefined {
  if (locked || (existing && hasManualContractorHours(existing))) return existing;
  const suggestion = observation.suggestion;
  if (!suggestion) {
    // Geen ontvangen punten is geen bewijs dat een eerdere meting onjuist was.
    if (!existing || existing.source !== 'gps_auto' || !observation.pointCount) return existing;
    const { projectHours: _hours, ...rest } = existing;
    return { ...rest, projectIds: [], start: '', end: '', hours: 0, kmOut: 0, kmDay: 0, kmBack: 0 };
  }
  const day = existing || emptyDay(observation.date);
  const hours = contractorGpsHours(suggestion, day.breakMinutes);
  return { ...day, source: 'gps_auto', start: suggestion.start, end: suggestion.end, hours,
    projectIds: suggestion.projectIds, projectHours: distributeProjectHours(suggestion.projectIds, suggestion.projectHours, hours),
    kmOut: suggestion.kmOut ?? day.kmOut, kmDay: suggestion.kmDay, kmBack: suggestion.kmBack ?? day.kmBack };
}

export function applyContractorGpsObservations(data: ContractorState, observations: ContractorGpsDay[], lockedWeeks: Record<string, unknown>): ContractorState {
  const days = new Map(data.days.map(day => [day.date, day]));
  for (const observation of observations) {
    const next = mergeContractorGpsDay(days.get(observation.date), observation, Boolean(lockedWeeks[mondayOf(observation.date)]));
    if (next) days.set(next.date, next);
  }
  return { ...data, days: [...days.values()].sort((a, b) => a.date.localeCompare(b.date)) };
}

export function contractorGpsDates(from: string, to: string, limit = 7): string[] {
  const result: string[] = [];
  for (let date = from; date <= to && result.length < limit; date = addDays(date, 1)) result.push(date);
  return result;
}
