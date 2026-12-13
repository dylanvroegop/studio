'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useUser } from '@/firebase';
import { type BankCostFilter } from '@/lib/bank-cost-summary';
import { PROJECT_COST_CATEGORIES, type ProjectCostCategory, type ProjectCostRow } from '@/lib/project-costs';
import { type TimeTotals } from '@/lib/time-entry-totals';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

import { KostenStartDate } from './KostenStartDate';
import { isReportDate, reportPeriodMonths, reportMonths, reportElapsed } from '@/lib/kosten-report-period';
import type { BankAccountView } from '@/lib/bank-overzicht';
import { Button } from '@/components/ui/button';
import { Loader2, RefreshCw } from 'lucide-react';
import { KnabRequestError, requestKnab } from '@/lib/knab-refresh-client';
import { Input } from '@/components/ui/input';
import { type CashDeposit } from '@/lib/kosten-cash';
import { parseScenarioAmount } from '@/lib/bank-cost-scenario';

interface Props {
  onBankSynced: () => Promise<void>;
  onRetryCosts: () => void;
  startDate: string;
  onStartDateChange: (value: string) => void;
  costs: ProjectCostRow[];
  privateCredits: ProjectCostRow[];
  cashDeposits: CashDeposit[] | null;
  onManageCashDeposits: () => void;
  categories: Array<{ value: BankCostFilter; label: string }>;
  loading: boolean;
  error: string | null;
  iban?: string;
}
import { FinancialDashboard, type DashboardSources } from './FinancialDashboard';
import type { DashboardTime } from '@/lib/financial-dashboard.mjs';
interface HoursResponse { dashboard?: DashboardTime; adjustments: Array<{ start_date: string; end_date: string; minutes: number; worked_days: number | null }>; gpsDates: string[]; dates: string[]; all: TimeTotals; months: Record<string, TimeTotals> }
const euro = (value: number): string => value.toLocaleString('nl-NL', { style: 'currency', currency: 'EUR' });
const hours = (minutes: number | null): string => minutes === null ? 'n.b.' : `${Math.floor(Math.round(minutes) / 60)} u ${Math.round(minutes) % 60} min`;

export function KostenTotalenTab({ costs, privateCredits, cashDeposits, onManageCashDeposits, categories, loading, error, startDate, onStartDateChange, onBankSynced, onRetryCosts, iban }: Props) {
  const { user } = useUser();
  const [bankBalance, setBankBalance] = useState<number | null>(null);
  const [bankLoading, setBankLoading] = useState(true);
  const [bankError, setBankError] = useState<string | null>(null);
  const [bankSyncedAt, setBankSyncedAt] = useState<string | null>(null);
  const [bankReconnectRequired, setBankReconnectRequired] = useState(false);
  const [bankConnecting, setBankConnecting] = useState(false);
  const [bankNotice, setBankNotice] = useState<string | null>(null);
  const bankRequestRef = useRef<AbortController | null>(null);
  const onBankSyncedRef = useRef(onBankSynced);
  onBankSyncedRef.current = onBankSynced;
  const [sources, setSources] = useState<DashboardSources|null>(null);
  const [sourceError, setSourceError] = useState(false);
  const [sourceRevision,setSourceRevision]=useState(0);
  useEffect(()=>{
    if(!user)return;
    const controller=new AbortController();
    setSources(null);setSourceError(false);
    void (async()=>{
      try{
        const token=await user.getIdToken();
        const response=await fetch('/api/financieen/dashboard?iban='+encodeURIComponent(iban||''),{headers:{Authorization:'Bearer '+token},cache:'no-store',signal:controller.signal});
        const data=await response.json();
        if(!response.ok||!data.ok)throw Error();
        if(!controller.signal.aborted)setSources(data);
      }catch{if(!controller.signal.aborted)setSourceError(true);}
    })();
    return ()=>controller.abort();
  },[user,iban,sourceRevision,costs]);
  const loadBankBalance = useCallback(async (sync = false) => {
    if (!user || bankRequestRef.current) return;
    const controller = new AbortController();
    bankRequestRef.current = controller;
    const signal = controller.signal;
    setBankLoading(true);
    setBankError(null);
    setBankNotice(null);
    let syncError: unknown = null;
    let overviewError: unknown = null;
    try {
      if (sync) {
        try {
          await requestKnab(user, '/api/bank/sync-enablebanking', { method: 'POST', signal });
          if (signal.aborted) return;
          setBankReconnectRequired(false);
        } catch (error) { syncError = error; }
      }
      // Ook bij een bankstoring het laatst opgeslagen saldo blijven tonen.
      try {
        const payload = await requestKnab<{ ok: boolean; data?: { accounts?: BankAccountView[]; connection?: { lastSyncedAt?: string; status?: string } } }>(
          user, '/api/bank/overview?provider=enablebanking&profile=personal', { signal }, 30_000,
        );
        const accounts = payload.data?.accounts;
        if (!Array.isArray(accounts) || !accounts.length || accounts.some((account) => account.currency !== 'EUR' || typeof account.latestBalanceAmount !== 'number' || !Number.isFinite(account.latestBalanceAmount))) {
          throw new Error('Geen volledig Knab-saldo beschikbaar.');
        }
        if (signal.aborted) return;
        setBankBalance(accounts.reduce((sum, account) => sum + Math.round(account.latestBalanceAmount! * 100), 0) / 100);
        setBankSyncedAt(payload.data?.connection?.lastSyncedAt || null);
        setBankReconnectRequired(Boolean(payload.data?.connection && payload.data.connection.status !== 'connected'));
      } catch (error) { overviewError = error; }
      if (signal.aborted) return;
      let costsRefreshed = false;
      if (sync && !syncError) {
        try {
          await onBankSyncedRef.current();
          setSourceRevision(n=>n+1);
          costsRefreshed = true;
        } catch {
          // Het kostenblok toont de oorzaak en kan zelfstandig opnieuw laden.
        }
      }
      if (syncError) throw syncError;
      if (overviewError) throw overviewError;
      if (sync && !signal.aborted) {
        setBankNotice(costsRefreshed ? 'Knab-saldo en kosten zijn bijgewerkt.' : 'Knab-saldo is bijgewerkt.');
      }
    } catch (error) {
      if (signal.aborted) return;
      if (error instanceof KnabRequestError && error.reconnectRequired) setBankReconnectRequired(true);
      setBankError(error instanceof Error ? error.message : 'Knab kon niet worden bijgewerkt.');
    } finally {
      if (bankRequestRef.current === controller) bankRequestRef.current = null;
      if (!signal.aborted) setBankLoading(false);
    }
  }, [user]);

  useEffect(() => {
    setBankBalance(null);
    setBankSyncedAt(null);
    setBankReconnectRequired(false);
    setBankConnecting(false);
    if (!user) { setBankLoading(false); return; }
    void loadBankBalance();
    return () => {
      bankRequestRef.current?.abort();
      bankRequestRef.current = null;
    };
  }, [loadBankBalance, user]);

  useEffect(() => {
    const url = new URL(window.location.href);
    const result = url.searchParams.get('bank');
    if (result === 'connected') setBankNotice('Knab is gekoppeld. De nieuwste gegevens worden geladen.');
    if (result === 'error') {
      setBankError(url.searchParams.get('message') || 'Knab koppelen is niet voltooid. Probeer het opnieuw.');
      setBankReconnectRequired(true);
    }
    if (result) {
      url.searchParams.delete('bank');
      url.searchParams.delete('message');
      window.history.replaceState(window.history.state, '', url);
    }
  }, []);

  const connectKnab = async () => {
    if (!user || bankConnecting || bankRequestRef.current) return;
    const controller = new AbortController();
    bankRequestRef.current = controller;
    setBankConnecting(true);
    setBankError(null);
    setBankNotice(null);
    try {
      const data = await requestKnab(user, '/api/bank/enablebanking/connect', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ institutionId: 'Knab', returnTo: '/totalen' }),
        signal: controller.signal,
      }, 30_000);
      if (controller.signal.aborted) return;
      if (!data.link || new URL(data.link).protocol !== 'https:') throw new Error('Knab gaf geen geldige koppellink terug.');
      window.location.assign(data.link);
    } catch (error) {
      if (controller.signal.aborted) return;
      setBankError(error instanceof Error ? error.message : 'Knab koppelen is mislukt.');
      setBankConnecting(false);
    } finally {
      if (bankRequestRef.current === controller) bankRequestRef.current = null;
    }
  };

  const [time, setTime] = useState<HoursResponse | null>(null);
  const [timeError, setTimeError] = useState(false);
  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    setTime(null);
    setTimeError(false);
    let inFlight = false;
    const load = async () => {
      if (inFlight || cancelled) return;
      inFlight = true;
      try {
        const token = await user.getIdToken();
        const response = await fetch(`/api/uren/totals?startDate=${encodeURIComponent(startDate)}`, { headers: { Authorization: `Bearer ${token}` }, cache: 'no-store' });
        const payload = await response.json();
        if (!response.ok || !payload.ok) throw new Error();
        if (!cancelled) { setTime(payload); setTimeError(false); }
      } catch { if (!cancelled) setTimeError(true); }
      finally { inFlight = false; }
    };
    void load();
    const interval = window.setInterval(() => void load(), 300000);
    const onFocus = () => void load();
    window.addEventListener('focus', onFocus);
    return () => { cancelled = true; window.clearInterval(interval); window.removeEventListener('focus', onFocus); };
  }, [user, startDate]);
  const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Amsterdam' }).format(new Date());
  if(!user)return <p>Financiën laden…</p>;
  return <div className="min-w-0 max-w-full space-y-4">
    <div className="space-y-2" aria-busy={bankLoading || bankConnecting}>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="outline" className="min-h-11 gap-2" disabled={bankLoading || bankConnecting} onClick={() => void loadBankBalance(true)}>
          {bankLoading ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <RefreshCw className="h-4 w-4" aria-hidden="true" />}
          {bankLoading ? 'Knab bijwerken…' : 'Knab bijwerken'}
        </Button>
        <Button type="button" variant={bankReconnectRequired ? 'default' : 'ghost'} className="min-h-11" disabled={bankLoading || bankConnecting} onClick={() => void connectKnab()}>{bankConnecting ? 'Knab openen…' : 'Knab opnieuw koppelen'}</Button>
      </div>
      {bankSyncedAt ? <p className="text-xs text-muted-foreground">Laatst bijgewerkt: {new Date(bankSyncedAt).toLocaleString('nl-NL', { timeZone: 'Europe/Amsterdam', dateStyle: 'short', timeStyle: 'short' })}</p> : null}
      {bankReconnectRequired ? <p className="text-sm">Bevestig de Knab-koppeling opnieuw om actuele gegevens op te halen.</p> : null}
      {bankError ? <p role="alert" className="break-words text-sm text-red-400">{bankError}{bankBalance !== null ? ' Het laatst opgehaalde saldo blijft zichtbaar.' : ''}</p> : null}
      {bankNotice ? <p role="status" className="text-sm text-emerald-500">{bankNotice}</p> : null}
    </div>

    <FinancialDashboard key={user.uid} uid={user.uid} costs={costs} privateCredits={privateCredits} cashDeposits={cashDeposits} onManageCashDeposits={onManageCashDeposits} categories={categories} loading={loading} error={error} onRetryCosts={onRetryCosts} startDate={startDate} onStartDateChange={onStartDateChange} today={today} sources={sources} sourceError={sourceError} onRetrySources={()=>setSourceRevision(n=>n+1)} time={time} timeError={timeError} bankBalance={bankBalance}/>
  </div>;
}
