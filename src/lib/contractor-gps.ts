import { buildGpsSessionDrafts, distanceMeters, type GpsSite } from './gps-work-sessions';

export interface OwnClientVisit { name: string; startAt: string; endAt: string }
export interface ContractorGpsContext { ownSites?: GpsSite[]; ownVisits?: OwnClientVisit[]; startKind?: string; startTime?: string }
export interface ContractorTravel { kmOut: number; kmDay: number; kmBack: number; origin: string; complete: boolean; legs: Array<{ from: string; to: string; km: number }>; warnings: string[] }
import { addDays, emptyDay, estimateContractorGps, distributeProjectHours, hoursFromTimes, mondayOf,
  type ContractorDay, type ContractorProject, type ContractorState, type GpsPoint, type GpsSuggestion } from './contractor';

export interface ContractorGpsDay {
  date: string;
  checkedAt: string;
  fingerprint: string;
  pointCount: number;
  suggestion: GpsSuggestion | null;
  warnings: string[];
  travel?: ContractorTravel;
}

export const CONTRACTOR_GPS_CALCULATION_VERSION = 'mixed-workday-fixed-travel-v5';

// Zoek de eerste aantoonbare rit vóór het eerste project. Stilstand vanaf
// middernacht telt niet mee; een losse snelheids-/locatiesprong evenmin.
function outboundStart(points: GpsPoint[], firstArrival: string): { start: string; uncertain: boolean } {
  const moving = points.map((point, index) => ({ point, index })).filter(({ point }) =>
    Date.parse(point.recorded_at) < Date.parse(firstArrival) && (point.speed_kmh ?? 0) > 7);
  const first = moving.find((entry, index) => {
    for (let next = index + 1; next < moving.length; next++) {
      const gap = Date.parse(moving[next].point.recorded_at) - Date.parse(entry.point.recorded_at);
      if (gap > 300_000) break;
      if (gap > 0 && distanceMeters(entry.point, moving[next].point) >= 100) return true;
    }
    return false;
  });
  if (!first) return { start: firstArrival, uncertain: true };
  const previous = points[first.index - 1];
  const gap = previous ? Date.parse(first.point.recorded_at) - Date.parse(previous.recorded_at) : Infinity;
  const startsAtPrevious = previous && gap <= 60_000 && (previous.speed_kmh ?? Infinity) <= 7;
  const start = startsAtPrevious ? previous.recorded_at : first.point.recorded_at;
  const startIndex = startsAtPrevious ? first.index - 1 : first.index;
  const stationaryBefore = points.slice(0, startIndex).some(point => {
    const minutes = (Date.parse(start) - Date.parse(point.recorded_at)) / 60_000;
    return minutes >= 5 && minutes <= 20 && point.speed_kmh != null && point.speed_kmh <= 2
      && distanceMeters(point, startsAtPrevious ? previous : first.point) <= 150;
  });
  return { start, uncertain: !stationaryBefore };
}

export function contractorLocationKey(data: ContractorState): string {
  return JSON.stringify([data.projects.map(p => [p.id, p.address.trim(), p.coords, p.active]), data.profile.originAddress, data.profile.originCoords, data.profile.fixedTravel]);
}

// Herken bezoeken zoals bij eigen klanten, maar tel voor deze aannemer de hele
// werkdag inclusief eerste rit, tot laatste vertrek. Alleen expliciete pauze gaat eraf.
export function calculateContractorGps(points: GpsPoint[], projects: ContractorProject[], origin: ContractorState['profile']['originCoords'], context: ContractorGpsContext = {}): GpsSuggestion | null {
  const sites: GpsSite[] = projects.filter(p => p.active && p.coords).map(p => ({
    key: p.id, address: p.address, latitude: p.coords!.lat, longitude: p.coords!.lng, quotes: [],
  }));
  const clean = points.filter(p => Number.isFinite(p.latitude) && Math.abs(p.latitude) <= 90
    && Number.isFinite(p.longitude) && Math.abs(p.longitude) <= 180 && Number.isFinite(Date.parse(p.recorded_at))
    && (p.accuracy_m == null || (p.accuracy_m >= 0 && p.accuracy_m <= 150)))
    .sort((a, b) => Date.parse(a.recorded_at) - Date.parse(b.recorded_at))
    .filter((p, i, all) => !i || p.recorded_at !== all[i - 1].recorded_at);
  let ambiguous = false;
  const ownSites = context.ownSites || [];
  const workPoints = clean.filter(p => {
    const nearby = [...sites, ...ownSites].filter(s => distanceMeters(p, s) <= 150);
    if (nearby.length > 1) { ambiguous = true; return false; }
    return p.speed_kmh == null || p.speed_kmh <= 7;
  }).map((p, i) => ({ ...p, id: String(i) }));
  const drafts = buildGpsSessionDrafts(workPoints, sites, []);
  if (!drafts.length) return null;
  const ownVisits = [...(context.ownVisits || []), ...buildGpsSessionDrafts(workPoints, ownSites, []).map(d => ({ name: d.site.quotes[0]?.clientName || d.site.address, startAt: d.startAt, endAt: d.endAt }))];
  const outbound = outboundStart(clean, drafts[0].startAt);
  const ownBefore = context.startKind === 'own' || ownVisits.some(v => Date.parse(v.startAt) < Date.parse(drafts[0].startAt));
  if (ownBefore) { outbound.start = drafts[0].startAt; outbound.uncertain = false; }
  else if (context.startKind === 'contractor' && context.startTime && /^\d{2}:\d{2}$/.test(context.startTime)) {
    // Corrigeer binnen dezelfde Amsterdamse kalenderdag, met de offset van het GPS-punt.
    const arrival = new Date(drafts[0].startAt);
    const parts = new Intl.DateTimeFormat('nl-NL', {timeZone:'Europe/Amsterdam',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(arrival).split(':').map(Number);
    const [h,m] = context.startTime.split(':').map(Number);
    if (h*60+m <= parts[0]*60+parts[1]) { outbound.start = new Date(arrival.getTime() - (parts[0]*60+parts[1]-h*60-m)*60000 - arrival.getUTCSeconds()*1000).toISOString(); outbound.uncertain = false; }
  }
  const weights: Record<string, number> = {};
  let excludedMs = 0;
  drafts.forEach((draft, index) => {
    // Alle tussentijd hoort bij het volgende project. Bij terugkeer op hetzelfde
    // project blijft materiaal halen dus volledig bij dat project horen.
    let from = Date.parse(index ? drafts[index - 1].endAt : outbound.start);
    const until = Date.parse(draft.endAt);
    const arrival = Date.parse(draft.startAt);
    if (index && ownVisits.some(v => Date.parse(v.endAt) > from && Date.parse(v.startAt) < arrival)) {
      excludedMs += arrival - from; from = arrival;
    }
    // Voorkom dubbel geboekte arbeid bij overlappende handmatige klantregistraties.
    const overlaps = ownVisits.map(v => [Math.max(from,Date.parse(v.startAt)),Math.min(until,Date.parse(v.endAt))]).filter(([a,b])=>b>a).sort((a,b)=>a[0]-b[0]);
    let overlap=0, previousEnd=from;
    for (const [a,b] of overlaps) { overlap += Math.max(0,b-Math.max(a,previousEnd)); previousEnd=Math.max(previousEnd,b); }
    excludedMs += overlap;
    weights[draft.site.key] = (weights[draft.site.key] || 0) + Math.max(0,until-from-overlap);
  });
  const projectIds = [...new Set(drafts.map(d => d.site.key))];
  const localClock = (v: string) => new Intl.DateTimeFormat('nl-NL', { timeZone: 'Europe/Amsterdam', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(v));
  const last = drafts[drafts.length - 1];
  const start = localClock(outbound.start), end = localClock(last.endAt);
  const ownClientMinutes = Math.round(excludedMs/60000);
  const workMinutes = Math.max(0,Math.round(hoursFromTimes(start,end,0)*60)-ownClientMinutes);
  const hours = Math.round(workMinutes/60*100)/100;
  const route = estimateContractorGps(clean, projects, origin);
  const warnings = ['Controleer het vertrek voor de eerste rit en het laatste vertrek van het werk.'];
  if (ownBefore) warnings.push('Eerst voor een eigen klant: aannemersuren beginnen bij aankomst op het eerste aannemersproject.');
  if (ownClientMinutes) warnings.push(`${ownClientMinutes} minuten voor eigen klanten en de bijbehorende wisselritten tellen niet mee als aannemersuren.`);
  if (outbound.uncertain) warnings.push(outbound.start === drafts[0].startAt
    ? 'De eerste rit is niet herkend. Starttijd staat op de eerste aankomst; vul het vertrek vanaf hotel/thuis in.'
    : 'Het echte vertrek is niet volledig vastgelegd. Starttijd is gebaseerd op de eerste beschikbare ritpunten; eerdere reistijd kan ontbreken. Corrigeer de starttijd als je die weet.');
  if (ambiguous) warnings.push('Overlappende projectlocaties: dubbelzinnige GPS-punten zijn niet toegewezen.');
  if (route?.warnings.some(w => w.includes('ontbreken of springen'))) warnings.push('GPS-punten ontbreken of springen; kilometers kunnen te laag zijn.');
  if (route?.kmOut == null || route?.kmBack == null) warnings.push('Heen-/terugkilometers niet volledig herkend; bestaande kilometers blijven behouden.');
  if (!clean.some(p => p.recorded_at > last.endAt && distanceMeters(p, last.site) > 150)) warnings.push('Nog geen vertrek na het laatste project herkend; de eindtijd is voorlopig.');
  return { start, end, hours, workMinutes, ownClientMinutes, ownVisits: ownVisits.map(v=>({name:v.name,start:localClock(v.startAt),end:localClock(v.endAt)})).filter((v,i,all)=>all.findIndex(w=>w.start===v.start&&w.end===v.end&&w.name===v.name)===i), visits: drafts.map(d=>({projectId:d.site.key,startAt:d.startAt,endAt:d.endAt})), firstArrival: localClock(drafts[0].startAt), outboundStartUncertain: outbound.uncertain,
    projectIds, projectHours: distributeProjectHours(projectIds, weights, hours),
    kmOut: route?.kmOut ?? null, kmDay: route?.kmDay ?? 0, kmBack: route?.kmBack ?? null, warnings };
}

export function contractorGpsHours(suggestion: GpsSuggestion, breakMinutes: number): number {
  return Math.round(Math.max(0,(suggestion.workMinutes ?? Math.round(hoursFromTimes(suggestion.start,suggestion.end,0)*60))-breakMinutes)/60*100)/100;
}

export function hasManualContractorHours(day: ContractorDay): boolean {
  return day.gpsManual === true || (day.source !== 'gps_auto' && Boolean(day.start || day.end || day.hours
    || day.breakMinutes || day.projectHours));
}

export function mergeContractorGpsDay(existing: ContractorDay | undefined, observation: ContractorGpsDay, locked: boolean): ContractorDay | undefined {
  if (locked) return existing;
  const suggestion = observation.suggestion;
  const travel = observation.travel;
  let day = existing;
  if (!day || !hasManualContractorHours(day)) {
    if (suggestion) {
      day = day || emptyDay(observation.date);
      const hours = contractorGpsHours(suggestion, day.breakMinutes);
      day = { ...day, source: 'gps_auto', start: suggestion.start, end: suggestion.end, hours,
        projectIds: suggestion.projectIds, projectHours: distributeProjectHours(suggestion.projectIds, suggestion.projectHours, hours),
        ...(!day.kmManual && !travel ? { kmOut: suggestion.kmOut ?? day.kmOut, kmDay: suggestion.kmDay, kmBack: suggestion.kmBack ?? day.kmBack } : {}) };
    } else if (day?.source === 'gps_auto' && observation.pointCount) {
      const rest = { ...day };
      delete rest.projectHours;
      day = { ...rest, projectIds: [], start: '', end: '', hours: 0,
        ...(!day.kmManual ? {kmOut:0,kmDay:0,kmBack:0} : {}) };
    }
  }
  if (day && !day.kmManual && travel?.complete) {
    day = { ...day, kmOut: travel.kmOut, kmDay: travel.kmDay, kmBack: travel.kmBack };
  }
  return day;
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
