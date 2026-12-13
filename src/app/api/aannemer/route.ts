import { mergeContractorSave } from '@/lib/contractor-save';
import { NextResponse } from 'next/server';
import { createHash } from 'node:crypto';
import { FieldValue } from 'firebase-admin/firestore';
import { z } from 'zod';
import { initFirebaseAdmin } from '@/firebase/admin';
import { resolveUid, noStoreHeaders } from '@/lib/bank-api-auth';
import { ensureDemoTrialActiveByUid } from '@/lib/demo-trial-server';
import { DEFAULT_USER_SETTINGS } from '@/lib/types-settings';
import { addDays, contractorStateSchema, daysForWeek, emptyContractor, mondayOf, todayAmsterdam, weekTotals, type ContractorState, type ContractorInvoice, type ContractorIssuer, type WeekInvoice } from '@/lib/contractor';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
class ContractorError extends Error { constructor(message: string, public status = 400) { super(message); } }
function reply(data: unknown, status = 200) { return NextResponse.json(data, { status, headers: noStoreHeaders() }); }
function fail(error: unknown) {
  if (error instanceof ContractorError) return reply({ error: error.message }, error.status);
  console.error('[aannemer]', error);
  return reply({ error: 'De aannemersadministratie kon niet worden verwerkt. Probeer opnieuw.' }, 500);
}
async function owner(request: Request) {
  const uid = await resolveUid(request).catch(() => null);
  if (!uid) throw new ContractorError('Log opnieuw in.', 401);
  const { firestore } = initFirebaseAdmin();
  return { uid, firestore, ref: firestore.doc('users/' + uid + '/contractor/private') };
}
const putSchema = z.object({ rev: z.number().int().nonnegative(), data: contractorStateSchema, base: contractorStateSchema.optional() });
const invoiceSchema = z.object({ week: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), rev: z.number().int().nonnegative() });
function readState(raw: FirebaseFirestore.DocumentData | undefined): ContractorState {
  if (!raw) return emptyContractor();
  return contractorStateSchema.parse(raw.data);
}
function invoiceWeeks(raw: FirebaseFirestore.DocumentData | undefined): Record<string, WeekInvoice> {
  return raw?.invoiceWeeks || {};
}
export async function GET(request: Request) {
  try {
    const { ref } = await owner(request);
    const raw = (await ref.get()).data();
    return reply({ rev: raw?.rev || 0, data: readState(raw), invoiceWeeks: invoiceWeeks(raw) });
  } catch (error) { return fail(error); }
}
export async function PUT(request: Request) {
  try {
    const { uid, firestore, ref } = await owner(request);
    const blocked = await ensureDemoTrialActiveByUid(uid);
    if (blocked) return blocked;
    if (Number(request.headers.get('content-length')) > 1_600_000) throw new ContractorError('De administratie is te groot.', 413);
    const parsed = putSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) throw new ContractorError(parsed.error.issues[0]?.message || 'Controleer de invoer.');
    const { rev, data, base } = parsed.data;
    if (Buffer.byteLength(JSON.stringify(data), 'utf8') > 750_000 || (base && Buffer.byteLength(JSON.stringify(base), 'utf8') > 750_000)) throw new ContractorError('De administratie is te groot.', 413);
    const next = await firestore.runTransaction(async tx => {
      const raw = (await tx.get(ref)).data();
      const old = readState(raw);
      let savedData = data;
      if ((raw?.rev || 0) !== rev) {
        if (!base) throw new ContractorError('Deze administratie is elders gewijzigd. Herlaad voordat je opnieuw opslaat.', 409);
        try { savedData = mergeContractorSave(base, data, old); }
        catch (error) { throw new ContractorError(error instanceof Error ? error.message : 'Gegevens elders gewijzigd.', 409); }
      }
      if (Buffer.byteLength(JSON.stringify(savedData), 'utf8') > 750_000) throw new ContractorError('De administratie is te groot.', 413);
      const locked = invoiceWeeks(raw);
      for (const week of Object.keys(locked)) {
        if (JSON.stringify(daysForWeek(old, week)) !== JSON.stringify(daysForWeek(savedData, week))) {
          throw new ContractorError('Een gefactureerde week is vastgezet. Pas een andere week aan.', 409);
        }
      }
      const nextRev = (raw?.rev || 0) + 1;
      tx.set(ref, { rev: nextRev, data: savedData, invoiceWeeks: locked, updatedAt: FieldValue.serverTimestamp() });
      return { rev: nextRev, data: savedData };
    });
    return reply(next);
  } catch (error) { return fail(error); }
}
function stringValue(value: unknown): string { return typeof value === 'string' || typeof value === 'number' ? String(value).trim() : ''; }
export async function POST(request: Request) {
  try {
    const { uid, firestore, ref } = await owner(request);
    const blocked = await ensureDemoTrialActiveByUid(uid);
    if (blocked) return blocked;
    const parsed = invoiceSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) throw new ContractorError('Ongeldige factuurweek.');
    const { week, rev } = parsed.data;
    const d = new Date(week + 'T12:00:00Z');
    if (!Number.isFinite(d.getTime()) || d.toISOString().slice(0, 10) !== week || mondayOf(week) !== week || week > todayAmsterdam()) {
      throw new ContractorError('Selecteer een geldige week (maandag).');
    }
    const invoiceId = 'contractor_' + createHash('sha256').update(uid + ':' + week).digest('hex');
    const invRef = firestore.doc('invoices/' + invoiceId);
    const counterRef = firestore.doc('counters/invoiceNumber_' + uid);
    const userRef = firestore.doc('users/' + uid);
    const businessRef = firestore.doc('businesses/' + uid);
    const result = await firestore.runTransaction(async tx => {
      const [stateSnap, invSnap, counterSnap, userSnap, businessSnap] = await Promise.all([
        tx.get(ref), tx.get(invRef), tx.get(counterRef), tx.get(userRef), tx.get(businessRef),
      ]);
      const raw = stateSnap.data();
      const locked = invoiceWeeks(raw);
      if (invSnap.exists) {
        if (invSnap.data()?.userId !== uid || !locked[week]) throw new ContractorError('Deze factuur bestaat al; controleer Facturen.', 409);
        return { invoice: locked[week], rev: raw?.rev || 0, invoiceWeeks: locked };
      }
      if (locked[week]) throw new ContractorError('Deze week is al gefactureerd.', 409);
      if ((raw?.rev || 0) !== rev) throw new ContractorError('Sla de actuele wijzigingen eerst op.', 409);
      const data = readState(raw);
      const profile = data.profile;
      const days = daysForWeek(data, week).filter(day => day.hours > 0 || day.kmOut + day.kmDay + day.kmBack > 0 || (day.materials || []).length > 0);
      if (!days.length || days.some(day => day.date > todayAmsterdam() || ((day.hours > 0 || day.kmOut + day.kmDay + day.kmBack > 0) && !day.projectIds.length))) throw new ContractorError('Voeg een project toe aan iedere dag met uren/kilometers. Toekomstige dagen kunnen niet worden gefactureerd.');
      if (![profile.name, profile.address, profile.postcode, profile.city].every(v => v.trim())) throw new ContractorError('Vul de officiële naam en het volledige factuuradres van de aannemer in.');
      if (profile.vatMode === 'reverse' && !profile.vatNumber.trim()) throw new ContractorError('Voor btw verlegd is het btw-nummer van de aannemer nodig.');
      const totals = weekTotals(days, profile);
      if (totals.total <= 0) throw new ContractorError('De factuur moet een positief bedrag hebben.');
      const settings = { ...DEFAULT_USER_SETTINGS, ...(userSnap.data()?.settings || {}) };
      const business = businessSnap.data() || {};
      const issuer: ContractorIssuer = {
        name: stringValue(settings.bedrijfsnaam || business.bedrijfsnaam),
        address: [stringValue(settings.adres), stringValue(settings.huisnummer)].filter(Boolean).join(' '),
        postcode: stringValue(settings.postcode), city: stringValue(settings.plaats),
        kvk: stringValue(settings.kvkNummer || business.kvkNummer),
        vatNumber: stringValue(settings.btwNummer || business.btwNummer),
        iban: stringValue(settings.iban), email: stringValue(settings.email || business.email),
      };
      if (![issuer.name, issuer.address, issuer.postcode, issuer.city, issuer.kvk, issuer.vatNumber, issuer.iban].every(Boolean)) {
        throw new ContractorError('Vul eerst je eigen bedrijfs-, btw- en bankgegevens in bij Instellingen.');
      }
      const configured = Number(settings.factuurNummerStart);
      const next = counterSnap.data()?.next;
      const number = typeof next === 'number' ? next : Number.isFinite(configured) ? configured : 460001;
      if (!Number.isSafeInteger(number) || number < 0) throw new ContractorError('De factuurnummerteller is ongeldig.');
      const prefix = stringValue(settings.factuurNummerPrefix);
      const numberLabel = prefix + String(number);
      const issueDate = todayAmsterdam();
      const term = Number(settings.standaardBetaaltermijnDagen);
      const dueDate = addDays(issueDate, Number.isInteger(term) && term >= 0 && term <= 365 ? term : 14);
      // Do not store origin/project coordinates in the invoice; they are private administrative data.
      const invoiceProfile = { ...profile, originAddress: '', originCoords: null };
      const materialProjectIds = new Set(days.flatMap(day => (day.materials || []).map(row => row.projectId)));
      const materialProjectNames = Object.fromEntries(data.projects.filter(p => materialProjectIds.has(p.id) && p.name.trim()).map(p => [p.id, p.name]));
      const workProjectIds = new Set(days.flatMap(day => day.projectIds));
      const projectDetails = Object.fromEntries(data.projects.filter(p => workProjectIds.has(p.id))
        .map(p => [p.id, { name: p.name, address: p.address }]));
      const invoiceData: ContractorInvoice = { week, end: addDays(week, 6), profile: invoiceProfile, issuer,
        days: days.map(day => ({ ...day, note: '' })), materialProjectNames, projectDetails, ...totals, issueDate, dueDate };
      const timestamp = FieldValue.serverTimestamp();
      tx.set(invRef, {
        userId: uid, quoteId: '', status: 'concept', invoiceType: 'eind',
        invoiceNumber: number, invoicePrefix: prefix, invoiceNumberLabel: numberLabel,
        createdAt: timestamp, updatedAt: timestamp, issueDate: new Date(issueDate + 'T12:00:00Z'), dueDate: new Date(dueDate + 'T12:00:00Z'),
        sourceQuote: { titel: 'Aannemer – ' + week + ' t/m ' + addDays(week, 6),
          klantSnapshot: { naam: profile.name, adres: profile.address, postcode: profile.postcode, plaats: profile.city,
            klanttype: 'zakelijk', btwNummer: profile.vatNumber, kvkNummer: profile.kvk, email: profile.email } },
        contractorInvoice: invoiceData,
        totalsSnapshot: { totaalExclBtw: totals.subtotal, btw: totals.vat, totaalInclBtw: totals.total },
        paymentSummary: { paidAmount: 0, openAmount: totals.total },
        notes: profile.vatMode === 'reverse' ? 'Btw verlegd' : '',
      });
      tx.set(counterRef, { next: number + 1, userId: uid, updatedAt: timestamp }, { merge: true });
      const invoice: WeekInvoice = { id: invoiceId, number: numberLabel, hours: totals.hours, km: totals.km, materials: totals.materials,
        subtotal: totals.subtotal, vat: totals.vat, total: totals.total };
      const newLocked = { ...locked, [week]: invoice };
      tx.set(ref, { rev: rev + 1, data, invoiceWeeks: newLocked, updatedAt: timestamp });
      return { invoice, rev: rev + 1, invoiceWeeks: newLocked };
    });
    return reply(result);
  } catch (error) { return fail(error); }
}
