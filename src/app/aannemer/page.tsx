'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AppNavigation } from '@/components/AppNavigation';
import { DashboardHeader } from '@/components/DashboardHeader';
import { ContractorProjection } from '@/components/contractor/ContractorProjection';
import { ContractorMaterials } from '@/components/contractor/ContractorMaterials';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { contractorDayConfirmed, contractorEvidenceKey } from '@/lib/contractor-review';
import { contractorGpsHours, type ContractorGpsDay } from '@/lib/contractor-gps';
import { Card, CardContent } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useUser } from '@/firebase';
import { addDays, dayKm, daysForWeek, emptyContractor, emptyDay, hoursFromTimes, distributeProjectHours, projectHoursIssue, projectHoursTotal, contractorMaterialSchema, mapsRoute, mondayOf, todayAmsterdam, weekDays, weekTotals, type ContractorState, type ContractorDay, type ContractorProfile, type ContractorProject, type ContractorCoords, type GpsSuggestion, type WeekInvoice } from '@/lib/contractor';
import { ChevronLeft, ChevronRight, MapPin, Mic, Navigation, Plus, ReceiptText, Save, Square, Trash2 } from 'lucide-react';

const euro = (n: number) => new Intl.NumberFormat('nl-NL', { style: 'currency', currency: 'EUR' }).format(n);
const fmt = (n: number) => new Intl.NumberFormat('nl-NL', { maximumFractionDigits: 2 }).format(n);
const duration = (hours: number) => { const minutes = Math.round(hours * 60); return `${Math.floor(minutes / 60)} uur ${minutes % 60} min`; };
const shortDate = (d: string) => new Intl.DateTimeFormat('nl-NL', { weekday: 'short', day: 'numeric', month: 'numeric', timeZone: 'UTC' }).format(new Date(d + 'T12:00:00Z'));
const inputClass = 'w-full rounded-md border border-input bg-background px-3 py-2 text-sm';
const MAX_AUDIO = 3_500_000;
const clamp = (value: string, max: number) => Math.min(max, Math.max(0, Number(value) || 0));

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <label className="block space-y-1 text-sm"><span className="text-muted-foreground">{label}</span>{children}</label>;
}
function Panel({ children }: { children: React.ReactNode }) {
  return <Card><CardContent className="space-y-4 p-4 sm:p-5">{children}</CardContent></Card>;
}
function RouteButton({ address }: { address: string }) {
  return <Button type="button" variant="outline" asChild disabled={!address.trim()}>
    {address.trim() ? <a href={mapsRoute(address)} target="_blank" rel="noopener noreferrer"><Navigation className="mr-2 h-4 w-4" />Route</a>
      : <span><Navigation className="mr-2 h-4 w-4" />Route</span>}
  </Button>;
}
type Briefing = { summary: string; tasks: string[]; transcript: string };
type ApiData = { rev: number; data: ContractorState; invoiceWeeks: Record<string, WeekInvoice> };

export default function AannemerPage() {
  const { user, isUserLoading } = useUser();
  const router = useRouter();
  const [data, setData] = useState<ContractorState>(emptyContractor);
  const savedData = useRef<ContractorState>(emptyContractor());
  const [rev, setRev] = useState(0);
  const [lockedWeeks, setLockedWeeks] = useState<Record<string, WeekInvoice>>({});
  const [loading, setLoading] = useState(true);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [tab, setTab] = useState('week');
  const [selectedDate, setSelectedDate] = useState(todayAmsterdam);
  const [startTime, setStartTime] = useState('07:30');
  const [startCheck, setStartCheck] = useState(false);
  const [gpsDays, setGpsDays] = useState<ContractorGpsDay[]>([]);
  const [gpsStatus, setGpsStatus] = useState('');
  const [savedVersion, setSavedVersion] = useState(0);
  const [confirmation, setConfirmation] = useState<{ text: string; action: () => void } | null>(null);
  const syncing = useRef(false);
  const [gps, setGps] = useState<GpsSuggestion | null>(null);
  const [taskProject, setTaskProject] = useState('');
  const [taskText, setTaskText] = useState('');
  const [transcript, setTranscript] = useState('');
  const [briefing, setBriefing] = useState<Briefing | null>(null);
  const [recording, setRecording] = useState(false);
  const [consent, setConsent] = useState(false);
  const [audio, setAudio] = useState<File | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const recordingTimeout = useRef<ReturnType<typeof setTimeout> | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const today = todayAmsterdam();
  const week = mondayOf(selectedDate);
  const currentDays = daysForWeek(data, week);
  const currentInvoice = lockedWeeks[week];
  const previewTotals = weekTotals(currentDays, data.profile);
  const totals = currentInvoice || previewTotals;
  const day = data.days.find(d => d.date === selectedDate) || emptyDay(selectedDate);
  const dayLocked = !!currentInvoice;
  const allocationIssue = projectHoursIssue(day);
  const allocatedHours = projectHoursTotal(day.projectHours || {});
  const gpsNetHours = gps ? distributeProjectHours(gps.projectIds, gps.projectHours, contractorGpsHours(gps, day.breakMinutes)) : {};
  const gpsDay = gpsDays.find(d => d.date === selectedDate);
  const liveSync = useRef({ dirty, busy, recording });
  liveSync.current = { dirty, busy, recording };
  const activeProjects = data.projects.filter(p => p.active);
  const projectName = (id: string) => data.projects.find(p => p.id === id)?.name || data.projects.find(p => p.id === id)?.address || 'Project';
  const briefingProject = taskProject || activeProjects[0]?.id || '';

  const request = useCallback(async (path: string, options: RequestInit = {}) => {
    if (!user) throw new Error('Log opnieuw in.');
    const headers = new Headers(options.headers);
    headers.set('Authorization', 'Bearer ' + await user.getIdToken());
    const response = await fetch(path, { ...options, headers, cache: 'no-store' });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      const e = new Error(result.error || result.message || 'Verzoek mislukt.') as Error & { transcript?: string };
      e.transcript = result.transcript;
      throw e;
    }
    return result;
  }, [user]);

  useEffect(() => {
    if (!isUserLoading && !user) router.replace('/login');
  }, [user, isUserLoading, router]);
  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    setLoading(true);
    setError('');
    request('/api/aannemer').then((r: ApiData) => {
      if (cancelled) return;
      setData(r.data); savedData.current = r.data; setRev(r.rev); setLockedWeeks(r.invoiceWeeks); setDirty(false);
      setTaskProject('');
      const params = new URLSearchParams(window.location.search), date=params.get('date');
      setSelectedDate(date && /^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(Date.parse(date)) ? date : todayAmsterdam());
      setStartCheck(params.get('check')==='start'); setGps(null);
    }).catch((e: Error) => { if (!cancelled) setError(e.message); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [user, request]);
  useEffect(() => {
    if (!user || loading) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    const refresh = async () => {
      if (cancelled) return;
      clearTimeout(timer);
      if (syncing.current || liveSync.current.dirty || liveSync.current.busy || liveSync.current.recording || document.visibilityState !== 'visible') {
        timer = setTimeout(refresh, 5000); return;
      }
      syncing.current = true;
      setBusy('GPS bijwerken');
      let pending = false;
      try {
        const result = await request('/api/aannemer/gps', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ week }) });
        if (cancelled) return;
        setData(result.data); savedData.current = result.data; setRev(result.rev); setLockedWeeks(result.invoiceWeeks);
        setGpsDays(result.gpsDays || []);
        pending = Boolean(result.sync?.pending);
        const warnings = result.sync?.warnings || [];
        setGpsStatus(warnings.length ? warnings.join(' ') : pending ? 'Eerdere dagen worden automatisch gecontroleerd.' : 'GPS automatisch bijgewerkt.');
      } catch (e) {
        if (!cancelled) setGpsStatus(e instanceof Error ? e.message : 'GPS bijwerken mislukt; automatisch opnieuw proberen.');
      } finally {
        syncing.current = false;
        setBusy(value => value === 'GPS bijwerken' ? '' : value);
        if (!cancelled) timer = setTimeout(refresh, pending ? 15000 : 300000);
      }
    };
    const visible = () => { if (document.visibilityState === 'visible') void refresh(); };
    void refresh();
    document.addEventListener('visibilitychange', visible);
    return () => { cancelled = true; clearTimeout(timer); document.removeEventListener('visibilitychange', visible); };
  }, [user, loading, week, savedVersion, request]);
  useEffect(() => () => {
    if (recordingTimeout.current) clearTimeout(recordingTimeout.current);
    if (recorder.current && recorder.current.state !== 'inactive') {
      recorder.current.onstop = null;
      recorder.current.stop();
    }
    streamRef.current?.getTracks().forEach(t => t.stop());
  }, []);

  function change(fn: (old: ContractorState) => ContractorState) {
    setData(fn); setDirty(true); setMessage('');
  }
  function changeProfile(patch: Partial<ContractorProfile>) {
    change(old => ({ ...old, profile: { ...old.profile, ...patch } }));
  }
  function changeDay(patch: Partial<ContractorDay>) {
    if (dayLocked) return;
    change(old => {
      const existing = old.days.find(d => d.date === selectedDate) || emptyDay(selectedDate);
      return { ...old, days: [...old.days.filter(d => d.date !== selectedDate), { ...existing, ...patch, ...(['kmOut','kmDay','kmBack'].some(key => key in patch) ? {kmManual:true} : {}), ...(!patch.source && ['start', 'end', 'breakMinutes', 'hours', 'projectIds', 'projectHours'].some(key => key in patch) ? { source: 'manual' as const, gpsManual: true } : patch.source === 'manual' ? { gpsManual: true } : {}) }] };
    });
  }
  function changeTime(patch: Partial<Pick<ContractorDay, 'start' | 'end' | 'breakMinutes'>>) {
    const next = { ...day, ...patch };
    const hours = Math.round(Math.max(0, hoursFromTimes(next.start, next.end, 0) * 60 - next.breakMinutes
      - (gpsDay?.suggestion?.ownClientMinutes || 0)) / 60 * 100) / 100;
    const projectHours = day.projectHours && day.projectIds.length === 1
      ? { [day.projectIds[0]]: hours }
      : day.projectHours && day.source !== 'manual' && !projectHoursIssue(day) && (day.hours > 0 || hours === 0)
        ? distributeProjectHours(day.projectIds, day.projectHours, hours) : day.projectHours;
    changeDay({ ...patch, hours, projectHours });
  }
  function changeTotalHours(value: string) {
    const hours = Math.round(clamp(value, 24) * 100) / 100;
    changeDay({ hours, source: 'manual', projectHours: day.projectHours && day.projectIds.length === 1
      ? { [day.projectIds[0]]: hours } : day.projectHours });
  }
  function changeProjectHours(projectId: string, value: string) {
    if (dayLocked || !day.projectIds.includes(projectId)) return;
    if (day.projectIds.length === 1) { changeTotalHours(value); return; }
    const projectHours = { ...day.projectHours };
    if (value === '') delete projectHours[projectId];
    else projectHours[projectId] = Math.round(clamp(value, 24) * 100) / 100;
    changeDay({ projectHours: Object.keys(projectHours).length ? projectHours : undefined, source: 'manual' });
  }
  function changeProject(id: string, patch: Partial<ContractorProject>) {
    change(old => ({ ...old, projects: old.projects.map(p => p.id === id ? { ...p, ...patch } : p) }));
  }
  function toggleProject(id: string) {
    const projectIds = day.projectIds.includes(id) ? day.projectIds.filter(p => p !== id) : [...day.projectIds, id];
    const remaining = Object.fromEntries(Object.entries(day.projectHours || {}).filter(([projectId]) => projectIds.includes(projectId)));
    changeDay({ projectIds, projectHours: projectIds.length > 1 && Object.keys(remaining).length ? remaining : undefined, source: 'manual' });
    setGps(null);
  }
  function selectDate(date: string) { if (date) { setSelectedDate(date); setGps(null); } }
  async function save(): Promise<number> {
    if (!dirty) return rev;
    for (const entry of data.days) {
      const issue = projectHoursIssue(entry);
      if (issue) throw new Error(shortDate(entry.date) + ': ' + issue);
      for (const row of entry.materials || []) {
        const checked = contractorMaterialSchema.safeParse(row);
        if (!checked.success) throw new Error(shortDate(entry.date) + ': ' + (checked.error.issues[0]?.message || 'Controleer de materiaalregels.'));
      }
    }
    const result = await request('/api/aannemer', {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ rev, data, base: savedData.current }),
    });
    if (result.data) { setData(result.data); savedData.current = result.data; }
    setRev(result.rev); setDirty(false); setMessage('Opgeslagen.'); setSavedVersion(v => v + 1);
    return result.rev;
  }
  async function reviewDay(action: 'confirm' | 'start', kind?: 'contractor' | 'own' | 'off') {
    await run(action==='confirm'?'Dag bevestigen':'Start opslaan', async()=>{
      const savedRev=await save();
      const result=await request('/api/aannemer/controle',{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({date:selectedDate,rev:savedRev,action,kind,time:startTime,evidenceKey:contractorEvidenceKey(gpsDay)})});
      setData(result.data);savedData.current=result.data;setRev(result.rev);setDirty(false);
      setStartCheck(false);setSavedVersion(v=>v+1);
      setMessage(action==='confirm'?'Dag bevestigd. Uren en kilometers staan vast; een nieuw GPS-voorstel wordt apart getoond.':'Startantwoord opgeslagen. GPS controleert de dag opnieuw.');
    });
  }
  async function run(label: string, action: () => Promise<void>) {
    setBusy(label); setError(''); setMessage('');
    try { await action(); } catch (e) { setError(e instanceof Error ? e.message : 'Er ging iets mis.'); }
    finally { setBusy(''); }
  }
  function createInvoice() {
    if (currentInvoice || previewTotals.total <= 0) return;
    setConfirmation({ text: 'Weekfactuur aanmaken met ' + fmt(previewTotals.hours) + ' uur en ' + fmt(previewTotals.km) + ' km? De week wordt vastgezet en krijgt een factuurnummer.', action: () => { void confirmInvoice(); } });
  }
  async function confirmInvoice() {
    if (currentInvoice || previewTotals.total <= 0) return;
    await run('Factuur maken', async () => {
      const savedRev = await save();
      const result = await request('/api/aannemer', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ week, rev: savedRev }) });
      setLockedWeeks(result.invoiceWeeks); setRev(result.rev);
      setMessage('Weekfactuur aangemaakt. Je kunt deze nu bekijken en downloaden.');
      router.push('/aannemer/factuur/' + result.invoice.id);
    });
  }
  async function linkAddress(address: string, projectId?: string) {
    if (!address.trim()) { setError('Vul eerst het adres in.'); return; }
    await run('Adres koppelen', async () => {
      const result = await request('/api/aannemer/locatie', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ address }) });
      if (projectId) changeProject(projectId, { coords: result.coords });
      else changeProfile({ originCoords: result.coords });
      setMessage('GPS-adres gekoppeld: ' + result.address);
    });
  }
  function captureLocation(projectId?: string) {
    setConfirmation({ text: 'Ben je nu op het adres dat je wilt koppelen?', action: () => { void confirmLocation(projectId); } });
  }
  async function confirmLocation(projectId?: string) {
    if (!navigator.geolocation) { setError('GPS is niet beschikbaar op dit apparaat.'); return; }
    await run('GPS vastleggen', async () => {
      const coords = await new Promise<ContractorCoords>((resolve, reject) => navigator.geolocation.getCurrentPosition(
        p => p.coords.accuracy <= 150 ? resolve({ lat: p.coords.latitude, lng: p.coords.longitude }) : reject(new Error('GPS is nog te onnauwkeurig. Probeer buiten opnieuw.')),
        () => reject(new Error('GPS is niet beschikbaar. Controleer de locatietoestemming.')),
        { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 },
      ));
      if (projectId) changeProject(projectId, { coords });
      else changeProfile({ originCoords: coords });
      setMessage('Locatie vastgelegd. Sla de wijzigingen op.');
    });
  }
  async function gpsSuggestion() {
    if (dirty) { setError('Sla je wijzigingen eerst op. Daarna wordt GPS automatisch bijgewerkt.'); return; }
    await run('GPS bijwerken', async () => {
      const result = await request('/api/aannemer/gps', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ week }) });
      setData(result.data); savedData.current = result.data; setRev(result.rev); setLockedWeeks(result.invoiceWeeks); setGpsDays(result.gpsDays || []);
      const observation = (result.gpsDays as ContractorGpsDay[]).find(d => d.date === selectedDate);
      setGps(observation?.suggestion || null);
      setGpsStatus(result.sync?.warnings?.join(' ') || 'GPS automatisch bijgewerkt.');
      if (!observation?.suggestion) setMessage('Nog geen herkenbaar projectbezoek op deze dag.');
    });
  }
  function applyGps() {
    if (!gps || dayLocked) return;
    setConfirmation({ text: 'De ingevoerde uren van deze dag vervangen door de GPS-meting? Controleer ook de pauze.', action: confirmGps });
  }
  function confirmGps() {
    if (!gps || dayLocked) return;
    const hours = contractorGpsHours(gps, day.breakMinutes);
    changeDay({ start: gps.start, end: gps.end, hours, projectIds: gps.projectIds, projectHours: gpsNetHours,
      kmOut: gpsDay?.travel?.complete ? gpsDay.travel.kmOut : day.kmOut, kmDay: gpsDay?.travel?.complete ? gpsDay.travel.kmDay : day.kmDay, kmBack: gpsDay?.travel?.complete ? gpsDay.travel.kmBack : day.kmBack, source: 'gps', gpsManual: true, kmManual: false });
    setGps(null); setMessage('GPS-voorstel toegepast. Controleer de uren en ritten en sla op.');
  }
  async function calculateCommute() {
    const projects = day.projectIds.map(id => data.projects.find(p => p.id === id)).filter((p): p is ContractorProject => !!p && !!p.address.trim());
    if (!data.profile.originAddress.trim() || !projects.length) { setError('Vul het vertrekadres in bij Gegevens en selecteer de projectadressen in bezoekvolgorde.'); return; }
    await run('Route berekenen', async () => {
      const calc = async (originAddress: string, destinationAddress: string) => {
        if (originAddress.trim().toLowerCase() === destinationAddress.trim().toLowerCase()) return 0;
        const result = await request('/api/generate-distance', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ originAddress, destinationAddress, quoteId: '', manualQuote: true }),
        });
        if (!Number.isFinite(result.distanceKmOneWay) || result.distanceKmOneWay < 0) throw new Error('Geen geldige routeafstand gevonden.');
        return Math.round(result.distanceKmOneWay * 100) / 100;
      };
      const [kmOut, kmBack] = await Promise.all([
        calc(data.profile.originAddress, projects[0].address),
        calc(projects[projects.length - 1].address, data.profile.originAddress),
      ]);
      changeDay({ kmOut, kmBack }); setMessage('Heen- en terugrit berekend op basis van de route. Dit zijn de afgesproken vergoedingskilometers, ook bij verblijf in een hotel.');
    });
  }
  function addProject() {
    const id = crypto.randomUUID();
    change(old => ({ ...old, projects: [...old.projects, { id, name: '', address: '', coords: null, active: true }] }));
    if (!briefingProject) setTaskProject(id);
  }
  function addTask() {
    const value = taskText.trim();
    if (!briefingProject || !value) return;
    change(old => ({ ...old, tasks: [...old.tasks, { id: crypto.randomUUID(), projectId: briefingProject, text: value, done: false, date: today }] }));
    setTaskText('');
  }
  async function startRecording() {
    if (!consent || recording || busy) return;
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') { setError('Opnemen wordt niet ondersteund. Plak een transcript of upload audio.'); return; }
    setError(''); setMessage('');
    let stream: MediaStream | null = null;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const mimeType = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm'].find(t => MediaRecorder.isTypeSupported(t));
      const rec = new MediaRecorder(stream, { ...(mimeType ? { mimeType } : {}), audioBitsPerSecond: 24000 });
      recorder.current = rec;
      const chunks: Blob[] = [];
      let size = 0;
      rec.ondataavailable = event => {
        if (!event.data.size) return;
        chunks.push(event.data); size += event.data.size;
        if (size >= MAX_AUDIO - 200000 && rec.state !== 'inactive') rec.stop();
      };
      rec.onerror = () => { setError('Opname mislukt. Probeer opnieuw.'); if (rec.state !== 'inactive') rec.stop(); };
      rec.onstop = () => {
        if (recordingTimeout.current) clearTimeout(recordingTimeout.current);
        stream?.getTracks().forEach(t => t.stop());
        streamRef.current = null; recorder.current = null; setRecording(false);
        const type = rec.mimeType || chunks[0]?.type || 'audio/webm';
        const ext = type.includes('mp4') ? 'm4a' : 'webm';
        const file = new File(chunks, 'werkbespreking.' + ext, { type });
        if (file.size > MAX_AUDIO || file.size === 0) setError('Opname leeg of te groot. Gebruik kortere opnames.');
        else { setAudio(file); setMessage('Opname klaar. Maak de werklijst met AI.'); }
      };
      rec.start(1000);
      setRecording(true); setAudio(null); setBriefing(null);
      recordingTimeout.current = setTimeout(() => { if (rec.state !== 'inactive') rec.stop(); }, 12 * 60_000);
    } catch {
      stream?.getTracks().forEach(t => t.stop()); streamRef.current = null;
      setRecording(false); setError('Microfoon niet beschikbaar. Controleer de toestemming.');
    }
  }
  async function analyzeBriefing() {
    if (!briefingProject || (!transcript.trim() && !audio)) return;
    await run('Werklijst maken', async () => {
      const form = new FormData();
      form.append('text', transcript);
      if (audio) form.append('audio', audio);
      try {
        const result = await request('/api/aannemer/werkbespreking', { method: 'POST', body: form });
        setBriefing(result); setTranscript(result.transcript); setAudio(null);
      } catch (error) {
        const t = (error as Error & { transcript?: string }).transcript;
        if (t && t !== transcript) { setTranscript(t); setAudio(null); }
        throw error;
      }
    });
  }
  function acceptBriefing() {
    if (!briefing || !briefingProject) return;
    const tasks = briefing.tasks.map(t => t.trim()).filter(Boolean);
    const summary = briefing.summary.trim();
    if (!tasks.length && !summary) return;
    change(old => {
      const existing = new Set(old.tasks.filter(t => t.projectId === briefingProject).map(t => t.text.trim().toLowerCase()));
      const unique = tasks.filter(t => { const key = t.toLowerCase(); if (existing.has(key)) return false; existing.add(key); return true; });
      return { ...old, tasks: [...old.tasks, ...unique.map(text => ({ id: crypto.randomUUID(), projectId: briefingProject, text, done: false, date: today }))],
        briefings: summary ? [...old.briefings, { id: crypto.randomUUID(), projectId: briefingProject, summary, date: today }] : old.briefings };
    });
    setBriefing(null); setTranscript(''); setAudio(null); setMessage('Werklijst toegevoegd. Sla op.');
  }

  return <div className="app-shell min-h-screen bg-background">
    <AppNavigation /><DashboardHeader user={user} title="Aannemer" />
    <main className="mx-auto max-w-4xl space-y-4 px-4 pb-16 pt-5 md:px-6">
      <div className="flex items-center justify-between gap-3">
        <div><h1 className="text-2xl font-semibold">Aannemer</h1><p className="text-sm text-muted-foreground">{data.profile.name || 'Eigen werkadministratie'}</p></div>
        <Button onClick={() => run('Opslaan', async () => { await save(); })} disabled={loading || !dirty || !!busy || recording}><Save className="mr-2 h-4 w-4" />{dirty ? 'Opslaan' : 'Opgeslagen'}</Button>
      </div>
      {busy && <p role="status" className="text-sm text-muted-foreground">{busy}…</p>}
      {error && <p role="alert" className="rounded-md border border-destructive/50 p-3 text-sm text-destructive">{error}</p>}
      {gpsStatus && <p role="status" className="text-xs text-muted-foreground">{gpsStatus}</p>}
      {message && <p role="status" className="text-sm text-emerald-500">{message}</p>}
      {loading || isUserLoading ? <p className="text-sm text-muted-foreground">Laden…</p> : !user ? null :
      <fieldset disabled={!!busy} className="min-w-0 space-y-4">
        <Tabs value={tab} onValueChange={value => { if (!recording) setTab(value); }} className="space-y-4">
          <TabsList className="grid h-auto w-full grid-cols-[0.72fr_1fr_1fr_0.95fr_1fr] [&>button]:min-h-9 [&>button]:px-0 [&>button]:text-[11px] min-[380px]:[&>button]:text-xs sm:[&>button]:text-sm">
            <TabsTrigger value="week">Week</TabsTrigger><TabsTrigger value="projection">Projectie</TabsTrigger>
            <TabsTrigger value="projects">Projecten</TabsTrigger>
            <TabsTrigger value="tasks">Werklijst</TabsTrigger><TabsTrigger value="profile">Gegevens</TabsTrigger>
          </TabsList>
          <TabsContent value="projection">
            <ContractorProjection data={data} invoices={lockedWeeks} today={today}
              onChange={projection => change(old => ({ ...old, projection }))} />
          </TabsContent>
          <TabsContent value="week" className="space-y-4">
            <Panel>
              <div className="flex items-center justify-between gap-1">
                <Button size="icon" variant="outline" onClick={() => selectDate(addDays(selectedDate, -7))} aria-label="Vorige week"><ChevronLeft className="h-4 w-4" /></Button>
                <div className="text-center"><h2 className="font-semibold">{shortDate(week)} – {shortDate(addDays(week, 6))}</h2><p className="text-xs text-muted-foreground">{week.slice(0, 4)} · {currentInvoice ? 'Gefactureerd' : 'Open week'}</p></div>
                <Button size="icon" variant="outline" onClick={() => selectDate(addDays(selectedDate, 7))} aria-label="Volgende week"><ChevronRight className="h-4 w-4" /></Button>
              </div>
              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="rounded-lg border p-2"><p className="text-xs text-muted-foreground">Uren</p><p className="text-xl font-semibold tabular-nums">{fmt(totals.hours)}</p></div>
                <div className="rounded-lg border p-2"><p className="text-xs text-muted-foreground">Kilometers</p><p className="text-xl font-semibold tabular-nums">{fmt(totals.km)}</p></div>
                <div className="rounded-lg border p-2"><p className="text-xs text-muted-foreground">Te factureren</p><p className="text-xl font-semibold tabular-nums text-emerald-500">{euro(totals.total)}</p></div>
              </div>
              <div className="grid grid-cols-7 gap-1">
                {weekDays(week).map(d => {
                  const row = currentDays.find(r => r.date === d);
                  return <button type="button" key={d} onClick={() => selectDate(d)} aria-pressed={d === selectedDate}
                    className={'min-w-0 rounded-md border p-1.5 text-center text-xs ' + (d === selectedDate ? 'border-primary bg-primary/10' : 'border-border')}>
                    <span className="block">{shortDate(d).split(' ')[0]}</span><span className="block font-semibold">{Number(d.slice(8))}</span>
                    <span className="block text-muted-foreground">{row?.hours ? fmt(row.hours) + 'u' : '–'}</span>
                  </button>;
                })}
              </div>
              <div className="flex items-center justify-between gap-2"><Button variant="ghost" size="sm" onClick={() => selectDate(today)}>Vandaag</Button>
                <Input aria-label="Kies datum" type="date" className="w-auto" value={selectedDate} onChange={e => selectDate(e.target.value)} />
              </div>
            </Panel>
            <Panel>
              <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-semibold capitalize">{shortDate(selectedDate)}</h2>
                <Button variant="outline" size="sm" disabled={dayLocked || selectedDate > today} onClick={gpsSuggestion}><MapPin className="mr-1 h-4 w-4" />GPS-voorstel</Button>
              </div>
              <fieldset disabled={dayLocked} className="space-y-4">
                <div className="space-y-3 rounded-md border p-3 text-sm">
                  <div className="flex justify-between gap-2"><h3 className="font-medium">Dagcontrole</h3><span>{contractorDayConfirmed(day,data.profile,gpsDay)?'Bevestigd':day.reviewedAt?'Opnieuw controleren':'Nog niet bevestigd'}</span></div>
                  <p>{day.start || '–'}–{day.end || '–'} · {duration(day.hours)} · {fmt(dayKm(day))} km · {euro(dayKm(day)*data.profile.kmRate)} kilometervergoeding</p>
                  {(gpsDay?.suggestion?.ownVisits || []).map((v,i)=><p key={i} className="text-xs text-muted-foreground">Eigen klant: {v.name} · {v.start}–{v.end}</p>)}
                  {day.reviewedAt && !contractorDayConfirmed(day,data.profile,gpsDay) && <p className="text-xs">Gegevens of GPS-voorstel gewijzigd. Je bevestigde uren en kilometers zijn behouden. Controleer het verschil hieronder.</p>}
                  <Button disabled={selectedDate>today || !!allocationIssue || contractorDayConfirmed(day,data.profile,gpsDay)} onClick={() => {
                    if (!day.hours && day.startKind !== 'off') {
                      setConfirmation({text:'Nul uur bevestigen? Nieuwe GPS-metingen vullen deze dag daarna niet meer automatisch aan.',action:()=>{void reviewDay('confirm');}});
                    } else void reviewDay('confirm');
                  }}>Klopt, dag bevestigen</Button>
                  <details open={startCheck || undefined}>
                    <summary className="cursor-pointer text-muted-foreground">Begintijd / eerst eigen klant</summary>
                    <div className="mt-2 space-y-2">
                      <p className="text-xs">Automatisch vanaf aankomst op het eerste project. De heen- en terugrit tellen niet als arbeid. Vul alleen een eerdere begintijd in als je toen al betaald werk deed, bijvoorbeeld een bespreking.</p>
                      <Field label="Betaald werk begonnen om"><Input type="time" value={startTime} onChange={e=>setStartTime(e.target.value)} /></Field>
                      <div className="flex flex-wrap gap-2"><Button size="sm" disabled={!startTime} onClick={()=>reviewDay('start','contractor')}>Begonnen voor aannemer</Button><Button size="sm" variant="outline" onClick={()=>reviewDay('start','own')}>Eerst eigen klant</Button><Button size="sm" variant="outline" onClick={()=>{ if(day.hours || dayKm(day)) setConfirmation({text:'Vandaag vrij: de uren en kilometers van deze dag op nul zetten?',action:()=>{void reviewDay('start','off');}}); else void reviewDay('start','off'); }}>Vandaag vrij</Button></div>
                      {day.startAnsweredAt && <p className="text-xs text-muted-foreground">Opgeslagen: {day.startKind==='own'?'eerst eigen klant':day.startKind==='off'?'vrij':`begonnen om ${day.startTime}`}. Handmatig gecorrigeerde uren blijven behouden.</p>}
                    </div>
                  </details>
                </div>
                <div className="space-y-2"><p className="text-sm text-muted-foreground">Projecten (selecteer in bezoekvolgorde)</p>
                  {!activeProjects.length && <Button variant="outline" onClick={() => setTab('projects')}>Project toevoegen</Button>}
                  {data.projects.filter(p => p.active || day.projectIds.includes(p.id)).map(p => <div key={p.id} className="flex items-center gap-2 rounded-md border p-2">
                    <label className="flex min-w-0 flex-1 items-center gap-2 text-sm"><input type="checkbox" className="h-5 w-5 shrink-0" checked={day.projectIds.includes(p.id)} onChange={() => toggleProject(p.id)} />
                      <span className="min-w-0 break-words">{p.name || p.address || 'Naamloos project'}{p.name && p.address && <span className="block text-xs text-muted-foreground">{p.address}</span>}</span>
                    </label><RouteButton address={p.address} />
                  </div>)}
                </div>
                {gpsDay && <div className="space-y-2 rounded-md border p-3 text-sm">
                  <p className="text-xs text-muted-foreground">Gemeten om {new Intl.DateTimeFormat('nl-NL', { timeZone: 'Europe/Amsterdam', day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(gpsDay.checkedAt))}</p>
                  <div className="flex justify-between gap-2"><span>Werkdag volgens GPS</span><strong>{gpsDay.suggestion ? fmt(contractorGpsHours(gpsDay.suggestion, day.breakMinutes)) + ' uur' : 'Geen bezoek herkend'}</strong></div>
                  <div className="flex justify-between gap-2"><span>{day.source === 'gps_auto' ? 'Automatisch ingevuld' : 'Handmatig / gecontroleerd'}</span><strong>{fmt(day.hours)} uur</strong></div>
                  {gpsDay.suggestion && <>
                    <p className="text-xs text-muted-foreground">{gpsDay.suggestion.start}–{gpsDay.suggestion.end} = {duration(contractorGpsHours(gpsDay.suggestion, 0))} · {day.breakMinutes} min pauze/privé afgetrokken · verschil {fmt(day.hours - contractorGpsHours(gpsDay.suggestion, day.breakMinutes))} uur</p>
                    {gpsDay.suggestion.firstArrival && <p className="text-xs text-muted-foreground">Eerste aankomst op project: {gpsDay.suggestion.firstArrival}. De rit hiernaartoe telt niet als arbeid.</p>}
                    {(gpsDay.suggestion.visits || []).map((visit, index) => <p key={index} className="text-xs text-muted-foreground">Aanwezig: {data.projects.find(p => p.id === visit.projectId)?.address || projectName(visit.projectId)} · {new Intl.DateTimeFormat('nl-NL', {timeZone:'Europe/Amsterdam',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(visit.startAt))}–{new Intl.DateTimeFormat('nl-NL', {timeZone:'Europe/Amsterdam',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(visit.endAt))}</p>)}
                    <p className="text-xs text-muted-foreground">Materiaal halen en tussenritten voor de aannemer tellen mee. Eigen klanturen en wisselritten worden apart gehouden.</p>
                    {gpsDay.suggestion.projectIds.map(id => <div key={id} className="flex justify-between gap-2 text-xs"><span>{projectName(id)}</span><span>{fmt(distributeProjectHours(gpsDay.suggestion!.projectIds, gpsDay.suggestion!.projectHours, contractorGpsHours(gpsDay.suggestion!, day.breakMinutes))[id])} uur GPS</span></div>)}
                  </>}
                  {(gpsDay.shortVisits || []).map(visit => {
                    const key = (v: typeof visit) => [v.projectId,v.startAt,v.endAt].join('/');
                    const confirmed = day.confirmedShortVisits || [];
                    const checked = confirmed.some(v => key(v) === key(visit));
                    const clock = (at: string) => new Intl.DateTimeFormat('nl-NL', {timeZone:'Europe/Amsterdam',hour:'2-digit',minute:'2-digit'}).format(new Date(at));
                    return <label key={key(visit)} className="flex items-center gap-2 break-words py-2">
                      <input type="checkbox" className="h-5 w-5 shrink-0" checked={checked}
                        disabled={dayLocked || (!checked && confirmed.length >= 20)}
                        onChange={() => changeDay({ confirmedShortVisits: checked
                          ? confirmed.filter(v => key(v) !== key(visit)) : [...confirmed, visit] })} />
                      <span className="min-w-0">Meetellen in GPS-voorstel na opslaan · {projectName(visit.projectId)} · {clock(visit.startAt)}–{clock(visit.endAt)}</span>
                    </label>;
                  })}
                  {[...gpsDay.warnings, ...(gpsDay.suggestion?.warnings || []).filter(w=>!data.profile.fixedTravel || !w.toLowerCase().includes('kilometer')), ...(gpsDay.travel?.warnings || [])].map((warning, index) => <p key={index} className="text-xs text-muted-foreground">{warning}</p>)}
                </div>}
                {gps && <div className="space-y-2 rounded-md border border-primary/50 p-3 text-sm">
                  <p className="font-medium">GPS-voorstel</p>
                  <p>{gps.start} – {gps.end} · {fmt(gps.hours)} uur vóór pauzes</p>
                  <div className="space-y-1">
                    {gps.projectIds.map(projectId => <div key={projectId} className="flex justify-between gap-2"><span>{projectName(projectId)}</span><strong>{fmt(gpsNetHours[projectId] ?? 0)} uur</strong></div>)}
                    <p className="text-xs text-muted-foreground">Tussentijd telt bij het volgende bezochte project. Pauze/privé is naar verhouding verdeeld.</p>
                  </div>
                  <p>Heen: {gps.kmOut == null ? 'onbekend' : fmt(gps.kmOut) + ' km'} · Tussendoor: {fmt(gps.kmDay)} km · Terug: {gps.kmBack == null ? 'onbekend' : fmt(gps.kmBack) + ' km'}</p>
                  {gps.warnings.map(w => <p key={w} className="text-xs text-muted-foreground">{w}</p>)}
                  <div className="flex gap-2"><Button size="sm" onClick={applyGps}>Toepassen</Button><Button size="sm" variant="ghost" onClick={() => setGps(null)}>Negeren</Button></div>
                </div>}
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <Field label="Begin aannemersuren"><Input type="time" value={day.start} onChange={e => changeTime({ start: e.target.value })} /></Field>
                  <Field label="Vertrek laatste project"><Input type="time" value={day.end} onChange={e => changeTime({ end: e.target.value })} /></Field>
                  <Field label="Pauze / privé (min)"><Input type="number" min={0} max={1440} value={day.breakMinutes} onChange={e => changeTime({ breakMinutes: Math.round(clamp(e.target.value, 1440)) })} /></Field>
                  <Field label="Factureerbare uren"><Input type="number" min={0} max={24} step="0.01" value={day.hours} onChange={e => changeTotalHours(e.target.value)} /></Field>
                </div>
                {day.projectIds.length > 0 && <div className="space-y-2 rounded-md border p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-medium">Uren per project</h3>
                    <span className="text-xs text-muted-foreground">{day.projectIds.length === 1 ? fmt(day.hours) : fmt(allocatedHours)} / {fmt(day.hours)} uur</span>
                  </div>
                  {day.projectIds.map(projectId => <label key={projectId} className="flex items-center justify-between gap-3 text-sm">
                    <span className="min-w-0 break-words">{data.projects.find(p => p.id === projectId)?.address || projectName(projectId)}<span className="block text-xs text-muted-foreground">{projectName(projectId)}</span></span>
                    <div className="flex shrink-0 items-center gap-1">
                      <Input type="number" inputMode="decimal" min={0} max={24} step="0.01" className="w-24 text-right tabular-nums"
                        aria-label={'Uren ' + (data.projects.find(p => p.id === projectId)?.address || projectName(projectId))}
                        placeholder="–" value={day.projectIds.length === 1 ? day.hours : day.projectHours?.[projectId] ?? ''}
                        onChange={e => changeProjectHours(projectId, e.target.value)} />
                      <span className="text-muted-foreground">u</span>
                    </div>
                  </label>)}
                  {day.projectIds.length > 1 && !day.projectHours && <p className="text-xs text-muted-foreground">Nog geen urenverdeling. Gebruik GPS-voorstel of vul de uren zelf in. Het bestaande dagtotaal blijft behouden.</p>}
                  {allocationIssue && <p role="alert" className="text-xs text-destructive">{allocationIssue}</p>}
                  {allocationIssue && day.projectHours && day.projectIds.every(projectId => day.projectHours?.[projectId] !== undefined) && allocatedHours <= 24 &&
                    <Button type="button" variant="outline" size="sm" onClick={() => changeTotalHours(String(allocatedHours))}>Neem projecttotaal over ({fmt(allocatedHours)} u)</Button>}
                  {day.projectIds.length > 1 && day.projectHours && !dayLocked && <Button type="button" variant="ghost" size="sm"
                    onClick={() => changeDay({ projectHours: undefined, source: 'manual' })}>Verdeling wissen</Button>}
                  <p className="text-xs text-muted-foreground">De uren per project moeten samen gelijk zijn aan de factureerbare uren. GPS kan de verdeling invullen; handmatig corrigeren blijft mogelijk.</p>
                </div>}
                <p className="text-xs text-muted-foreground">Arbeidsuren: eerste aankomst tot laatste vertrek, inclusief zakelijke tussenritten. De heenrit, terugrit, eigen klanturen, wisselritten en pauze/privé tellen niet mee. Kilometervergoeding staat hier los van.</p>
                <ContractorMaterials key={selectedDate} rows={day.materials || []} projects={data.projects}
                  dayProjectIds={day.projectIds} locked={dayLocked} busy={!!busy}
                  request={request} run={run} onChange={materials => changeDay({ materials })} />
                <div className="grid grid-cols-3 gap-2">
                  <Field label="Heen (km)"><Input type="number" min={0} max={2000} step="0.1" value={day.kmOut} onChange={e => changeDay({ kmOut: clamp(e.target.value, 2000) })} /></Field>
                  <Field label="Tussendoor (km)"><Input type="number" min={0} max={2000} step="0.1" value={day.kmDay} onChange={e => changeDay({ kmDay: clamp(e.target.value, 2000) })} /></Field>
                  <Field label="Terug (km)"><Input type="number" min={0} max={2000} step="0.1" value={day.kmBack} onChange={e => changeDay({ kmBack: clamp(e.target.value, 2000) })} /></Field>
                </div>
                {data.profile.fixedTravel && <div className="space-y-1 text-xs text-muted-foreground"><p>Vaste vergoeding: {data.profile.originAddress} → eerste klus → tussenstops → laatste klus → Lelystad. Hotel en eigen klant vooraf veranderen deze vergoeding niet.</p>{gpsDay?.travel?.legs.map((l,i)=><p key={i}>{l.from} → {l.to}: {fmt(l.km)} km</p>)}</div>}
                <Button variant="outline" size="sm" onClick={calculateCommute}>Heen/terug berekenen</Button>
                <Field label="Notitie (optioneel)"><Input maxLength={300} value={day.note} onChange={e => changeDay({ note: e.target.value })} /></Field>
                <div className="flex items-center justify-between text-sm"><span className="text-muted-foreground">{fmt(dayKm(day))} km · {fmt(day.hours)} uur</span>
                  <span className="font-semibold">{euro(weekTotals([day], data.profile).subtotal)} excl. btw</span></div>
              </fieldset>
              {dayLocked && <p className="text-xs text-muted-foreground">Deze week is vastgezet bij het maken van de factuur.</p>}
            </Panel>
            <Panel>
              <div className="flex items-center gap-2"><ReceiptText className="h-5 w-5 text-emerald-500" /><h2 className="font-semibold">Weekfactuur</h2></div>
              {currentInvoice ? <><p className="text-sm text-muted-foreground">Factuur {currentInvoice.number} · {euro(currentInvoice.total)}</p>
                <Button asChild className="w-full"><Link href={'/aannemer/factuur/' + currentInvoice.id}>Bekijk factuur</Link></Button></> :
                <><div className="space-y-2 text-sm">
                  <div className="flex justify-between"><span>{fmt(previewTotals.hours)} uur × {euro(data.profile.rate)}</span><strong>{euro(previewTotals.labor)}</strong></div>
                  <div className="flex justify-between"><span>{fmt(previewTotals.km)} km × {euro(data.profile.kmRate)}</span><strong>{euro(previewTotals.travel)}</strong></div>
                  <div className="flex justify-between"><span>Doorberekende materialen</span><strong>{euro(previewTotals.materials)}</strong></div>
                  {currentDays.some(d => d.materials?.length) && <p className="text-xs text-muted-foreground">Materiaalnamen en gebruiksomschrijvingen staan op de factuur. Niet-doorberekende materialen worden alleen vermeld.</p>}
                  <div className="flex justify-between border-t pt-2"><span>{data.profile.vatMode === 'reverse' ? 'Btw verlegd' : '21% btw'}</span><span>{euro(previewTotals.vat)}</span></div>
                  <div className="flex justify-between text-base"><strong>Totaal</strong><strong>{euro(previewTotals.total)}</strong></div>
                </div><Button className="w-full" disabled={previewTotals.total <= 0 || week > today || recording} onClick={createInvoice}>Maak weekfactuur</Button>
                <p className="text-xs text-muted-foreground">Zelfde nummerreeks als Facturen. Geen offerte. Controleer bedragen en btw-regeling; de factuur wordt niet automatisch verzonden.</p></>}
            </Panel>
          </TabsContent>
          <TabsContent value="projects" className="space-y-3">
            <Button className="w-full" onClick={addProject}><Plus className="mr-2 h-4 w-4" />Project toevoegen</Button>
            {data.projects.map(p => <Panel key={p.id}>
              <Field label="Projectnaam"><Input maxLength={120} value={p.name} placeholder="Bijv. renovatie Amsterdam" onChange={e => changeProject(p.id, { name: e.target.value })} /></Field>
              <Field label="Projectadres"><Input maxLength={300} value={p.address} placeholder="Straat, huisnummer, postcode, plaats" onChange={e => changeProject(p.id, { address: e.target.value, coords: null })} /></Field>
              <div className="flex flex-wrap items-center gap-2"><RouteButton address={p.address} />
                <Button variant="outline" size="sm" disabled={!p.address.trim()} onClick={() => linkAddress(p.address, p.id)}><MapPin className="mr-1 h-4 w-4" />{p.coords ? 'GPS opnieuw koppelen' : 'Koppel GPS-adres'}</Button>
                <Button variant="ghost" size="sm" onClick={() => captureLocation(p.id)}>GPS hier vastleggen</Button>
              </div>
              <div className="flex justify-between gap-2 text-xs text-muted-foreground"><span>{p.coords ? 'GPS-locatie gekoppeld' : p.address.trim() ? 'GPS wordt na opslaan automatisch gekoppeld' : 'Vul een adres in voor automatische GPS-uren'}</span>
                <label className="flex items-center gap-2"><input type="checkbox" checked={p.active} onChange={e => changeProject(p.id, { active: e.target.checked })} />Actief</label></div>
            </Panel>)}
          </TabsContent>
          <TabsContent value="tasks" className="space-y-3">
            <Panel>
              <Field label="Project">
                <select className={inputClass} value={briefingProject} disabled={recording || !!briefing} onChange={e => { setTaskProject(e.target.value); setBriefing(null); setTranscript(''); setAudio(null); }}>
                  {!data.projects.length && <option value="">Voeg eerst een project toe</option>}
                  {data.projects.map(p => <option key={p.id} value={p.id}>{p.name || p.address || 'Naamloos project'}{!p.active ? ' (inactief)' : ''}</option>)}
                </select>
              </Field>
              {!briefingProject ? <Button variant="outline" onClick={() => setTab('projects')}>Project toevoegen</Button> : <>
                <div className="flex items-center gap-2"><Mic className="h-5 w-5 text-primary" /><h2 className="font-semibold">Werkbespreking</h2></div>
                <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={consent} disabled={recording} onChange={e => setConsent(e.target.checked)} />De gesprekspartner weet dat ik opneem en gaat akkoord.</label>
                <div className="flex flex-wrap items-center gap-2">
                  {recording ? <Button variant="destructive" onClick={() => recorder.current?.stop()}><Square className="mr-2 h-4 w-4" />Stop opname</Button>
                    : <Button disabled={!consent} onClick={startRecording}><Mic className="mr-2 h-4 w-4" />Opnemen</Button>}
                  <label className="text-sm"><span className="sr-only">Audio uploaden</span><input type="file" accept="audio/*,.webm,.m4a,.mp3" disabled={recording || !consent} className="max-w-[200px] text-xs"
                    onChange={e => { const f = e.target.files?.[0]; if (f && f.size <= MAX_AUDIO) { setAudio(f); setBriefing(null); } else if (f) setError('Maximaal 3,5 MB per opname.'); e.target.value = ''; }} /></label>
                </div>
                {audio && <p className="text-xs text-muted-foreground">Opname gereed · {Math.round(audio.size / 1024)} KB <button type="button" className="underline" onClick={() => setAudio(null)}>Verwijder</button></p>}
                <textarea className={inputClass + ' min-h-24'} maxLength={30000} value={transcript} disabled={recording} onChange={e => { setTranscript(e.target.value); setBriefing(null); }} placeholder="Of plak de uitleg / het transcript uit ChatGPT…" />
                <Button className="w-full" disabled={recording || (!transcript.trim() && !audio)} onClick={analyzeBriefing}>Maak werklijst met AI</Button>
                <p className="text-xs text-muted-foreground">Opnames maximaal 12 minuten of 3,5 MB. Alleen de goedgekeurde korte samenvatting en taken worden opgeslagen.</p>
                {briefing && <div className="space-y-2 rounded-md border p-3">
                  <p className="text-sm font-medium">Controleer de AI-werklijst</p>
                  <Input maxLength={240} value={briefing.summary} onChange={e => setBriefing({ ...briefing, summary: e.target.value })} />
                  {briefing.tasks.map((t, i) => <div key={i} className="flex gap-2"><Input maxLength={300} value={t} onChange={e => setBriefing({ ...briefing, tasks: briefing.tasks.map((v, j) => i === j ? e.target.value : v) })} />
                    <Button size="icon" variant="ghost" aria-label="Verwijder voorgestelde taak" onClick={() => setBriefing({ ...briefing, tasks: briefing.tasks.filter((_, j) => j !== i) })}><Trash2 className="h-4 w-4" /></Button></div>)}
                  <div className="flex gap-2"><Button onClick={acceptBriefing}>Voeg toe aan werklijst</Button><Button variant="ghost" onClick={() => setBriefing(null)}>Sluiten</Button></div>
                </div>}
              </>}
            </Panel>
            {briefingProject && <Panel>
              <div className="flex items-center justify-between"><h2 className="font-semibold">Werklijst</h2><span className="text-sm text-muted-foreground">{data.tasks.filter(t => t.projectId === briefingProject && t.done).length}/{data.tasks.filter(t => t.projectId === briefingProject).length} klaar</span></div>
              {data.briefings.filter(b => b.projectId === briefingProject).slice(-1).map(b => <p key={b.id} className="text-sm text-muted-foreground">{b.summary}</p>)}
              <div className="flex gap-2"><Input placeholder="Nieuwe klus…" value={taskText} maxLength={300} onChange={e => setTaskText(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); addTask(); } }} /><Button size="icon" aria-label="Voeg taak toe" onClick={addTask}><Plus className="h-4 w-4" /></Button></div>
              {data.tasks.filter(t => t.projectId === briefingProject).sort((a, b) => Number(a.done) - Number(b.done)).map(t => <div key={t.id} className="flex items-center gap-2 rounded-md border p-2">
                <input aria-label={t.done ? 'Taak heropenen' : 'Taak afvinken'} type="checkbox" checked={t.done} className="h-5 w-5 shrink-0"
                  onChange={e => change(old => ({ ...old, tasks: old.tasks.map(v => v.id === t.id ? { ...v, done: e.target.checked } : v) }))} />
                <Input aria-label="Taak" maxLength={300} className={'flex-1 border-0 ' + (t.done ? 'text-muted-foreground line-through' : '')} value={t.text}
                  onChange={e => change(old => ({ ...old, tasks: old.tasks.map(v => v.id === t.id ? { ...v, text: e.target.value } : v) }))} />
                <Button size="icon" variant="ghost" aria-label="Verwijder taak" onClick={() => change(old => ({ ...old, tasks: old.tasks.filter(v => v.id !== t.id) }))}><Trash2 className="h-4 w-4" /></Button>
              </div>)}
            </Panel>}
          </TabsContent>
          <TabsContent value="profile" className="space-y-3">
            <Panel>
              <h2 className="font-semibold">Aannemer · factuurgegevens</h2>
              <Field label="Officiële bedrijfsnaam"><Input maxLength={200} value={data.profile.name} onChange={e => changeProfile({ name: e.target.value })} /></Field>
              <Field label="Factuuradres"><Input maxLength={200} value={data.profile.address} onChange={e => changeProfile({ address: e.target.value })} /></Field>
              <div className="grid grid-cols-2 gap-3"><Field label="Postcode"><Input maxLength={20} value={data.profile.postcode} onChange={e => changeProfile({ postcode: e.target.value })} /></Field>
                <Field label="Plaats"><Input maxLength={100} value={data.profile.city} onChange={e => changeProfile({ city: e.target.value })} /></Field></div>
              <div className="grid grid-cols-2 gap-3"><Field label="KvK-nummer"><Input maxLength={30} value={data.profile.kvk} onChange={e => changeProfile({ kvk: e.target.value })} /></Field>
                <Field label="Btw-nummer"><Input maxLength={40} value={data.profile.vatNumber} onChange={e => changeProfile({ vatNumber: e.target.value })} /></Field></div>
              <Field label="E-mail"><Input type="email" maxLength={200} value={data.profile.email} onChange={e => changeProfile({ email: e.target.value })} /></Field>
            </Panel>
            <Panel>
              <h2 className="font-semibold">Tarief en btw</h2>
              <div className="grid grid-cols-2 gap-3"><Field label="Uurtarief excl. btw (€)"><Input type="number" min={0} max={1000} step="0.01" value={data.profile.rate} onChange={e => changeProfile({ rate: clamp(e.target.value, 1000) })} /></Field>
                <Field label="Km-vergoeding (€)"><Input type="number" min={0} max={1000} step="0.01" value={data.profile.kmRate} onChange={e => changeProfile({ kmRate: clamp(e.target.value, 1000) })} /></Field></div>
              <Field label="Btw-regeling"><select className={inputClass} value={data.profile.vatMode} onChange={e => changeProfile({ vatMode: e.target.value === '21' ? '21' : 'reverse' })}><option value="reverse">Btw verlegd</option><option value="21">21% btw</option></select></Field>
              <p className="text-xs text-muted-foreground">Controleer de afspraken en de toepasselijke btw-regeling. Tarieven worden bij facturatie vastgelegd.</p>
            </Panel>
            <Panel>
              <h2 className="font-semibold">Vertrekadres (optioneel)</h2>
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={!!data.profile.fixedTravel} onChange={e=>changeProfile({fixedTravel:e.target.checked})} />Automatisch vaste heen/terugvergoeding vanaf dit adres</label>
              <p className="text-xs text-muted-foreground">Dagcontrole: maandag t/m zaterdag. Startvraag 07:30 bij onzekere start; dagcontrole 18:00. Zet meldingen aan bij Instellingen → Meldingen.</p>
              <Field label="Adres voor kilometerberekening"><Input maxLength={300} placeholder="Straat, huisnummer, postcode, plaats" value={data.profile.originAddress} onChange={e => changeProfile({ originAddress: e.target.value, originCoords: null })} /></Field>
              <div className="flex flex-wrap gap-2"><Button size="sm" variant="outline" onClick={() => linkAddress(data.profile.originAddress)} disabled={!data.profile.originAddress.trim()}>{data.profile.originCoords ? 'GPS opnieuw koppelen' : 'Koppel GPS-adres'}</Button>
                <Button size="sm" variant="ghost" onClick={() => captureLocation()}>GPS hier vastleggen</Button></div>
              <p className="text-xs text-muted-foreground">{data.profile.originCoords ? 'GPS-vertrekpunt gekoppeld. ' : ''}Heen- en terugritten worden alleen als kilometers geboekt, niet als arbeidsuren.</p>
            </Panel>
          </TabsContent>
        </Tabs>
      </fieldset>}
    </main>
    <AlertDialog open={!!confirmation} onOpenChange={open => { if (!open) setConfirmation(null); }}>
      <AlertDialogContent><AlertDialogHeader><AlertDialogTitle>Bevestigen</AlertDialogTitle><AlertDialogDescription>{confirmation?.text}</AlertDialogDescription></AlertDialogHeader>
        <AlertDialogFooter><AlertDialogCancel>Annuleren</AlertDialogCancel><AlertDialogAction onClick={() => { const action = confirmation?.action; setConfirmation(null); action?.(); }}>Doorgaan</AlertDialogAction></AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
    {dirty && !loading && <div className="fixed bottom-4 right-4 z-40"><Button className="shadow-lg" disabled={!!busy || recording} onClick={() => run('Opslaan', async () => { await save(); })}><Save className="mr-2 h-4 w-4" />Opslaan</Button></div>}
  </div>;
}
