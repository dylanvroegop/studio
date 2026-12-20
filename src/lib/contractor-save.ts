import { contractorStateSchema, type ContractorState } from './contractor';

const equal = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);
const timeKeys = ['projectIds', 'start', 'end', 'breakMinutes', 'hours', 'source', 'gpsManual', 'projectHours'];
const kmKeys = ['kmOut', 'kmDay', 'kmBack', 'kmManual'];
const time = (day: Record<string, unknown> | undefined): Record<string, unknown> => Object.fromEntries(timeKeys.map(k => [k, day?.[k]]));

// Een achtergrondimport mag Opslaan niet laten mislukken of nieuwe GPS-dagen
// laten verdwijnen. Werkelijke gelijktijdige handmatige conflicten blijven een fout.
export function mergeContractorSave(base: ContractorState, edited: ContractorState, latest: ContractorState): ContractorState {
  function merge(before: any, ours: any, theirs: any, field: string): any {
    // Oudere administraties hebben nog geen boodschappen per project.
    if (field === 'shopping' || field === 'unassignedWork') { before ??= []; ours ??= []; theirs ??= []; }
    if (equal(ours, before)) return theirs;
    if (equal(theirs, before) || equal(ours, theirs)) return ours;
    if (Array.isArray(before) && Array.isArray(ours) && Array.isArray(theirs) && ['projects', 'days', 'tasks', 'shopping', 'briefings', 'unassignedWork'].includes(field)) {
      const key = field === 'days' ? 'date' : 'id';
      const ids = [...new Set([...theirs, ...ours].map(v => v[key]))];
      return ids.map(id => merge(before.find(v => v[key] === id), ours.find(v => v[key] === id), theirs.find(v => v[key] === id), field + ':' + id)).filter(Boolean);
    }
    if (before && ours && theirs && field.startsWith('projects:') && ours.address !== before.address) {
      if (theirs.address !== before.address && theirs.address !== ours.address) throw new Error('Projectadres is ook elders handmatig gewijzigd.');
      return { ...merge(before, ours, { ...theirs, address: before.address, coords: before.coords }, 'project'), coords: ours.coords };
    }
    if (ours && theirs && field.startsWith('days:') && theirs.source === 'gps_auto' && !theirs.gpsManual) {
      const result = { ...theirs };
      if (!equal(time(ours), time(before))) {
        for (const key of timeKeys) { if (ours[key] === undefined) delete result[key]; else result[key] = ours[key]; }
        result.source = 'manual'; result.gpsManual = true;
      }
      if (!equal(Object.fromEntries(kmKeys.map(k=>[k,ours[k]])), Object.fromEntries(kmKeys.map(k=>[k,before?.[k]])))) {
        for (const key of kmKeys) { if (ours[key]===undefined) delete result[key]; else result[key]=ours[key]; }
        result.kmManual=true;
      }
      for (const key of ['note', 'materials', 'confirmedShortVisits', 'startKind','startTime','startAnsweredAt','reviewedAt','reviewedDayKey','reviewedGpsKey']) {
        const value = merge(before?.[key], ours[key], theirs[key], key);
        if (value === undefined) delete result[key]; else result[key] = value;
      }
      return result;
    }
    if (before && ours && theirs && !Array.isArray(ours) && typeof ours === 'object' && typeof theirs === 'object') {
      const result: Record<string, unknown> = {};
      for (const key of new Set([...Object.keys(before), ...Object.keys(ours), ...Object.keys(theirs)])) {
        const value = merge(before[key], ours[key], theirs[key], key);
        if (value !== undefined) result[key] = value;
      }
      return result;
    }
    throw new Error('Deze gegevens zijn ook elders handmatig gewijzigd. Je invoer blijft staan; herlaad pas nadat je die hebt overgenomen.');
  }
  return contractorStateSchema.parse(merge(base, edited, latest, 'state'));
}
