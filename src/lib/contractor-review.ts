import type { ContractorDay, ContractorProfile } from './contractor';
import type { ContractorGpsDay } from './contractor-gps';

// Alleen inhoud vergelijken: een nieuwe ophaaltijd maakt dezelfde dag niet opnieuw onzeker.
export function contractorDayReviewKey(day: ContractorDay, profile: ContractorProfile): string {
  return JSON.stringify([day.date,day.start,day.end,day.breakMinutes,day.hours,day.projectIds,
    Object.entries(day.projectHours || {}).sort(),day.kmOut,day.kmDay,day.kmBack,day.materials || [],profile.rate,profile.kmRate,...(day.confirmedShortVisits?.length ? [day.confirmedShortVisits] : [])]);
}
export function contractorEvidenceKey(gps?: ContractorGpsDay): string {
  const s=gps?.suggestion, t=gps?.travel;
  const shortWarnings=(gps?.warnings || []).filter(w=>w.startsWith('Controleer korte stop:'));
  return JSON.stringify([s ? [s.start,s.end,s.hours,s.projectIds,s.projectHours,s.ownClientMinutes,s.ownVisits,s.outboundStartUncertain] : null,
    t ? [t.complete,t.kmOut,t.kmDay,t.kmBack] : null, ...(shortWarnings.length ? [shortWarnings] : [])]);
}
export function contractorDayConfirmed(day: ContractorDay, profile: ContractorProfile, gps?: ContractorGpsDay): boolean {
  return Boolean(day.reviewedAt && day.reviewedDayKey===contractorDayReviewKey(day,profile)
    && day.reviewedGpsKey===contractorEvidenceKey(gps));
}
export function contractorNotificationSlot(now: Date): 'start'|'review'|null {
  const date=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Amsterdam',year:'numeric',month:'2-digit',day:'2-digit'}).format(now);
  if(new Date(date+'T12:00:00Z').getUTCDay()===0)return null;
  const clock=new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Amsterdam',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(now);
  if(clock>='07:30'&&clock<'08:30')return 'start';
  if(clock>='18:00'&&clock<'21:00')return 'review';
  return null;
}
