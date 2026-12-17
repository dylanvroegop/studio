import { GpsSyncError, traccarList, trackerDevice } from './traccar-client-server';
import { createHash, randomUUID } from 'node:crypto';
import { FieldValue } from 'firebase-admin/firestore';
import { addDays, amsterdamDayRange, contractorStateSchema, todayAmsterdam, weekDays, type ContractorState, type GpsPoint } from './contractor';
import { contractorShortVisits, CONTRACTOR_GPS_CALCULATION_VERSION, applyContractorGpsObservations, calculateContractorGps, contractorShortVisitWarnings, contractorGpsDates, contractorLocationKey, type ContractorGpsDay } from './contractor-gps';
import { geocodeContractorAddress } from './contractor-geocode';
import { loadContractorOwnContext } from './contractor-context-server';
import { calculateContractorTravel } from './contractor-travel-server';
import { supabaseAdmin } from './supabase-admin';

// Een andere rekenregel herberekent ook eerder opgeslagen automatische dagen.
const fingerprint = (data: ContractorState, ownSignature: string): string => createHash('sha256').update(CONTRACTOR_GPS_CALCULATION_VERSION + contractorLocationKey(data) + ownSignature + JSON.stringify(data.days.filter(d => d.startKind || d.confirmedShortVisits?.length).map(d => [d.date,d.startKind,d.startTime,d.confirmedShortVisits]))).digest('hex');
export interface ContractorGpsSyncResult {
  updatedDays: number;
  warnings: string[];
  pending: boolean;
  from?: string;
}

async function loadDay(deviceId: number, date: string): Promise<GpsPoint[]> {
  const range = amsterdamDayRange(date);
  const raw = await traccarList<{ latitude: number; longitude: number; speed?: number; accuracy?: number; valid?: boolean; deviceTime?: string; fixTime?: string; serverTime?: string }>(
    '/api/positions?' + new URLSearchParams({ deviceId: String(deviceId), ...range }));
  return raw.filter(p => p.valid !== false).map(p => ({ latitude: p.latitude, longitude: p.longitude,
    speed_kmh: typeof p.speed === 'number' ? p.speed * 1.852 : null, accuracy_m: p.accuracy ?? null,
    // Traccar selecteert op fixTime. Een latere upload mag geen nieuwe werktijd opleveren.
    recorded_at: p.fixTime || p.deviceTime || '' }))
    .filter(p => Number.isFinite(p.latitude) && Math.abs(p.latitude) <= 90 && Number.isFinite(p.longitude) && Math.abs(p.longitude) <= 180
      && (p.accuracy_m == null || (p.accuracy_m >= 0 && p.accuracy_m <= 150))
      && Date.parse(p.recorded_at) >= Date.parse(range.from) && Date.parse(p.recorded_at) < Date.parse(range.to) && Date.parse(p.recorded_at) <= Date.now())
    .map(p => ({ ...p, recorded_at: new Date(p.recorded_at).toISOString() }));
}

export async function readContractorGpsWeek(firestore: FirebaseFirestore.Firestore, uid: string, week: string): Promise<ContractorGpsDay[]> {
  const ref = firestore.doc(`users/${uid}/contractor/private`);
  const docs = await firestore.getAll(...weekDays(week).map(date => ref.collection('gpsDays').doc(date)));
  return docs.filter(doc => doc.exists).map(doc => doc.data() as ContractorGpsDay);
}

// De bestaande GPS-monitor roept dit ook zonder geopende app aan. Elke beurt pakt
// een kleine historische batch plus vandaag/gisteren; een nieuw adres reset die scan.
export async function syncContractorGps(firestore: FirebaseFirestore.Firestore, uid: string, week?: string): Promise<ContractorGpsSyncResult> {
  if (!process.env.CALVORA_USER_ID?.trim() || uid !== process.env.CALVORA_USER_ID.trim()) {
    return { updatedDays: 0, warnings: ['Voor dit account is geen GPS-tracker gekoppeld.'], pending: false };
  }
  const ref = firestore.doc(`users/${uid}/contractor/private`);
  const metaRef = firestore.doc(`users/${uid}/contractor/gpsSync`);
  const raw = (await ref.get()).data();
  if (!raw) return { updatedDays: 0, warnings: [], pending: false };
  const initial = contractorStateSchema.parse(raw.data);
  if (!initial.projects.some(p => p.active && (p.coords || p.address.trim()))) return { updatedDays: 0, warnings: [], pending: false };
  const lease = randomUUID();
  const now = Date.now();
  const acquired = await firestore.runTransaction(async tx => {
    const meta = (await tx.get(metaRef)).data() || {};
    if (Number(meta.leaseUntil || 0) > now) return null;
    tx.set(metaRef, { lease, leaseUntil: now + 120_000 }, { merge: true });
    return meta;
  });
  if (!acquired) return { updatedDays: 0, warnings: [], pending: true };
  try {
    const data = structuredClone(initial);
    const warnings: string[] = [];
    // Beperk gelijktijdige Google-verzoeken; fouten blijven zichtbaar en worden later opnieuw geprobeerd.
    const unresolved = data.projects.filter(p => p.active && p.address.trim() && !p.coords);
    const offset = Number(acquired.locationOffset || 0) % Math.max(1, unresolved.length);
    const missing = [...unresolved.slice(offset), ...unresolved.slice(0, offset)].slice(0, 4);
    for (let i = 0; i < missing.length; i += 4) {
      await Promise.all(missing.slice(i, i + 4).map(async p => {
        try { p.coords = (await geocodeContractorAddress(p.address)).coords; }
        catch { warnings.push(`${p.name || p.address}: adres niet herkend. Vul straat, huisnummer en plaats in.`); }
      }));
    }
    if (data.profile.originAddress.trim() && !data.profile.originCoords) {
      try { data.profile.originCoords = (await geocodeContractorAddress(data.profile.originAddress)).coords; }
      catch { warnings.push('Vertrekadres niet herkend; heen-/terugkilometers kunnen ontbreken.'); }
    }
    const today = todayAmsterdam();
    let trackingFrom = String(acquired.trackingFrom || '');
    if (!trackingFrom) {
      try {
        const result = await supabaseAdmin.from('gps_work_settings').select('enabled_from').eq('user_id', uid).maybeSingle();
        if (result.error) throw result.error;
        const value = String(result.data?.enabled_from || '');
        if (/^\d{4}-\d{2}-\d{2}$/.test(value) && value <= today) trackingFrom = value;
      } catch { warnings.push('Begin van de GPS-historie kon niet worden opgehaald; dit wordt later opnieuw geprobeerd.'); }
    }
    const datesInState = data.days.map(d => d.date).filter(d => d <= today);
    // Neem ook de start van de bestaande klant-GPS mee. Zonder die instelling
    // starten we bij de administratie, minimaal de afgelopen 30 dagen. Oudere
    // weken openen verruimt het begin blijvend, ook bij later ingevulde adressen.
    const from = [String(acquired.from || today), trackingFrom || today, addDays(today, -30), ...datesInState, ...(week && week <= today ? [week] : [])].sort()[0];
    const own = await loadContractorOwnContext(firestore, uid, from, today).catch(() => {
      throw new GpsSyncError('own_context', 'Controle van eigen klanturen of projectadressen mislukt.');
    });
    warnings.push(...own.warnings);
    const key = fingerprint(data, own.signature);
    const reset = acquired.fingerprint !== key || from < String(acquired.from || today);
    const cursor = reset ? from : String(acquired.cursor || from);
    const backfill = contractorGpsDates(cursor, today, 3);
    // Controleer ook later binnengekomen fixen nadat de historische scan klaar is.
    const recent = contractorGpsDates(addDays(today, -6), today);
    const dates = [...new Set([...(week ? weekDays(week) : []), ...recent, ...backfill])].filter(d => d <= today).sort();
    const cached = await firestore.getAll(...dates.map(d => ref.collection('gpsDays').doc(d)));
    const due = dates.filter((date, index) => {
      const previous = cached[index].data() as ContractorGpsDay | undefined;
      if (!previous || previous.fingerprint !== key) return true;
      if (data.profile.fixedTravel && !previous.travel?.complete &&
        (previous.suggestion || data.days.find(d => d.date === date)?.projectIds.length)) return true;
      const ttl = date >= addDays(today, -1) ? 240_000 : recent.includes(date) ? 3600_000 : 86400_000;
      return Date.now() - Date.parse(previous.checkedAt) > ttl;
    });
    const observations: ContractorGpsDay[] = [];
    let failure: GpsSyncError | undefined;
    const completed = new Set(dates.filter(d => !due.includes(d)));
    if (due.length && data.projects.some(p => p.active && p.coords)) {
      const device = await trackerDevice();
      for (let i = 0; i < due.length; i += 4) {
        await Promise.all(due.slice(i, i + 4).map(async date => {
          try {
            const points = await loadDay(device.id, date);
            const previous = cached[dates.indexOf(date)].data() as ContractorGpsDay | undefined;
            const day = data.days.find(d => d.date === date);
            const shortVisits = contractorShortVisits(points, data.projects, {ownSites:own.sites})
              .map(v => ({projectId:v.site.key, startAt:v.startAt, endAt:v.endAt}));
            const suggestion = calculateContractorGps(points, data.projects, data.profile.originCoords, {
              ownSites: own.sites, ownVisits: own.visits[date], startKind: day?.startKind, startTime: day?.startTime, confirmedShortVisits: day?.confirmedShortVisits,
            });
            // Een onvolledige herlevering mag een bewezen werkdag niet inkorten of wissen.
            if (previous?.suggestion && points.length < previous.pointCount &&
              (!suggestion || suggestion.start > previous.suggestion.start || suggestion.end < previous.suggestion.end)) {
              completed.add(date);
              warnings.push(date + ': minder GPS-punten dan bij de vorige meting. Eerdere meting behouden.');
              return;
            }
            let travel;
            const routeWarnings: string[] = [];
            try { travel = await calculateContractorTravel(firestore, uid, data, date, points, suggestion); }
            catch { routeWarnings.push('Routeberekening mislukt; bestaande vergoedingskilometers blijven behouden. Probeer GPS bijwerken opnieuw.'); }
            // Vaste vergoeding mag nooit terugvallen op de feitelijke hotelrit.
            if (data.profile.fixedTravel && !travel) travel = { origin:data.profile.originAddress,kmOut:0,kmDay:0,kmBack:0,complete:false,legs:[],warnings:[] };
            observations.push({ date, checkedAt: new Date().toISOString(), fingerprint: key, pointCount: points.length,
              suggestion, shortVisits, ...(travel ? {travel} : {}), warnings: [...warnings, ...routeWarnings, ...contractorShortVisitWarnings(points, data.projects, {ownSites:own.sites,confirmedShortVisits:day?.confirmedShortVisits}),
                ...(!points.length ? ['Geen GPS-punten ontvangen voor deze dag.'] : [])] });
            completed.add(date);
          } catch (error) {
            failure = error instanceof GpsSyncError ? error :
              new GpsSyncError('day_processing', 'GPS-verwerking mislukt.');
            warnings.push(date + ': ' + failure.message + ' Eerdere uren behouden.');
          }
        }));
      }
    }
    if (failure && !observations.length) throw failure;
    let nextCursor = cursor;
    for (const date of backfill) { if (!completed.has(date)) break; nextCursor = addDays(date, 1); }
    return await firestore.runTransaction(async tx => {
      const [currentSnap, metaSnap] = await Promise.all([tx.get(ref), tx.get(metaRef)]);
      if (metaSnap.data()?.lease !== lease) return { updatedDays: 0, warnings: ['GPS-controle wordt opnieuw uitgevoerd.'], pending: true };
      const currentRaw = currentSnap.data();
      if (!currentRaw) return { updatedDays: 0, warnings: [], pending: false };
      const current = contractorStateSchema.parse(currentRaw.data);
      // Een gewijzigd adres tijdens het ophalen maakt alle berekeningen ongeldig.
      if (contractorLocationKey(current) !== contractorLocationKey(initial)) {
        tx.set(metaRef, { leaseUntil: 0 }, { merge: true });
        return { updatedDays: 0, warnings: ['Projectadres gewijzigd; GPS wordt opnieuw gecontroleerd.'], pending: true };
      }
      // Een startantwoord tijdens het ophalen wordt bij de volgende beurt verwerkt.
      if (JSON.stringify(current.days.map(d=>[d.date,d.startKind,d.startTime,d.confirmedShortVisits])) !== JSON.stringify(initial.days.map(d=>[d.date,d.startKind,d.startTime,d.confirmedShortVisits]))) {
        tx.set(metaRef, {leaseUntil:0}, {merge:true});
        return {updatedDays:0,warnings:['Startantwoord opgeslagen; opnieuw berekenen.'],pending:true};
      }
      const located = { ...current, projects: current.projects.map(p => ({ ...p, coords: data.projects.find(v => v.id === p.id)!.coords })), profile: { ...current.profile, originCoords: data.profile.originCoords } };
      const merged = applyContractorGpsObservations(located, observations, currentRaw.invoiceWeeks || {});
      const validated = contractorStateSchema.parse(merged);
      const updatedDays = validated.days.filter(d => JSON.stringify(d) !== JSON.stringify(current.days.find(old => old.date === d.date))).length;
      if (JSON.stringify(validated) !== JSON.stringify(current)) {
        tx.update(ref, { data: validated, rev: (currentRaw.rev || 0) + 1, updatedAt: FieldValue.serverTimestamp() });
      }
      for (const observation of observations) tx.set(ref.collection('gpsDays').doc(observation.date), observation);
      tx.set(metaRef, { fingerprint: key, from, trackingFrom, cursor: nextCursor, locationOffset: offset + missing.length, leaseUntil: 0, checkedAt: new Date().toISOString(), warnings }, { merge: true });
      return { updatedDays, warnings, pending: own.pending || (nextCursor <= today && nextCursor !== cursor), from };
    }).catch(error => {
      if (error instanceof GpsSyncError) throw error;
      throw new GpsSyncError('save', 'GPS-resultaten opslaan mislukt.');
    });
  } finally {
    await firestore.runTransaction(async tx => {
      const meta = (await tx.get(metaRef)).data();
      if (meta?.lease === lease) tx.set(metaRef, { leaseUntil: 0 }, { merge: true });
    });
  }
}
