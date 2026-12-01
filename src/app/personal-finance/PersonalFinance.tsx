'use client';

import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Planner } from './planner';
import WidgetSettings from '@/components/WidgetSettings';
import { PersonalTabs, personalTabs } from '@/components/PersonalTabs';
import { usePathname, useRouter } from 'next/navigation';
import { doc, onSnapshot, runTransaction, type Firestore } from 'firebase/firestore';
import { ArrowDown, ArrowUp, Plus, Pencil, Trash2 } from 'lucide-react';
import { z } from 'zod';

import { AppNavigation } from '@/components/AppNavigation';
import { DashboardHeader } from '@/components/DashboardHeader';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useFirestore, useUser } from '@/firebase';
import { parseScenarioAmount } from '@/lib/bank-cost-scenario';

const euros = new Intl.NumberFormat('nl-NL', { style: 'currency', currency: 'EUR' });
const scopes = ['Altijd', 'Met bus', 'Zonder bus'] as const;
type Scope = typeof scopes[number];
const scenarios = ['Met bus', 'Zonder bus'] as const;
const expenseSchema = z.object({
  id: z.string().uuid(),
  name: z.string().min(1).max(120),
  scope: z.enum(scopes).optional(),
  amountCents: z.number().int().positive().max(9_999_999_999),
});
const expenseListSchema = z.array(expenseSchema);
type Expense = z.infer<typeof expenseSchema>;

function expenseScope(expense: Expense): Scope {
  if (expense.scope) return expense.scope;
  return /^(apartament|appartement|apartement|apartment)$/i.test(expense.name.trim()) ? 'Zonder bus' : 'Altijd';
}

function TravelBudget({ firestore, uid }: { firestore: Firestore; uid: string }) {
  const userRef = useMemo(() => doc(firestore, 'users', uid), [firestore, uid]);
  const nameInput = useRef<HTMLInputElement>(null);
  const [scenario, setScenario] = useState<typeof scenarios[number]>('Zonder bus');
  const [scope, setScope] = useState<Scope>('Altijd');
  const [expenses, setExpenses] = useState<Expense[] | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [name, setName] = useState('');
  const [amount, setAmount] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftId, setDraftId] = useState<string | null>(null);
  const [toDelete, setToDelete] = useState<Expense | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');

  useEffect(() => onSnapshot(userRef, (snapshot) => {
    const result = expenseListSchema.safeParse(snapshot.data()?.travelMonthlyExpenses ?? []);
    setExpenses(result.success ? result.data : null);
    setLoadError(!result.success);
  }, () => {
    setExpenses(null);
    setLoadError(true);
  }), [userRef, loadAttempt]);

  function resetForm() {
    setScope('Altijd');
    setEditingId(null);
    setDraftId(null);
    setName('');
    setAmount('');
    setFormError('');
  }

  async function changeExpense(change: { expense: Expense; editing: boolean } | { removeId: string }) {
    setFormError('');
    setSaving(true);
    try {
      await runTransaction(firestore, async (transaction) => {
        const snapshot = await transaction.get(userRef);
        const rows = expenseListSchema.parse(snapshot.data()?.travelMonthlyExpenses ?? []);
        let updated: Expense[];
        if ('removeId' in change) {
          updated = rows.filter((row) => row.id !== change.removeId);
        } else {
          const { expense, editing } = change;
          const exists = rows.some((row) => row.id === expense.id);
          if (editing && !exists) throw new Error('expense-removed');
          updated = exists ? rows.map((row) => row.id === expense.id ? expense : row) : [...rows, expense];
        }
        transaction.set(userRef, { travelMonthlyExpenses: updated }, { merge: true });
      });
      if ('removeId' in change) {
        setToDelete(null);
        if (editingId === change.removeId) resetForm();
      } else {
        resetForm();
      }
    } catch (error) {
      setFormError(error instanceof Error && error.message === 'expense-removed'
        ? 'Deze kostenpost is inmiddels verwijderd. Voeg de post eventueel opnieuw toe.'
        : 'Wijziging kon niet worden opgeslagen. Probeer opnieuw.');
    } finally {
      setSaving(false);
    }
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving || !expenses) return;
    const parsed = parseScenarioAmount(amount);
    const result = expenseSchema.safeParse({
      id: editingId ?? draftId ?? crypto.randomUUID(),
      name: name.trim(),
      scope,
      amountCents: parsed === null ? 0 : Math.round(parsed * 100),
    });
    if (!result.success) {
      setFormError(name.trim() ? 'Vul een geldig positief maandbedrag in.' : 'Vul een naam in voor de kostenpost.');
      return;
    }
    if (!editingId) setDraftId(result.data.id);
    void changeExpense({ expense: result.data, editing: Boolean(editingId) });
  }

  function edit(expense: Expense) {
    setEditingId(expense.id);
    setScope(expenseScope(expense));
    setDraftId(null);
    setName(expense.name);
    setAmount((expense.amountCents / 100).toFixed(2).replace('.', ','));
    setFormError('');
    nameInput.current?.focus();
  }

  function included(expense: Expense, option: typeof scenarios[number]) {
    const appliesTo = expenseScope(expense);
    return appliesTo === 'Altijd' || appliesTo === option;
  }
  const visibleExpenses = expenses?.filter(expense => included(expense, scenario)) ?? [];

  return (
    <Card>
      <CardContent className="space-y-5 p-4 sm:p-6">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-2">
          <h2 className="text-base font-semibold">Maandelijkse lasten tijdens je reis</h2>

        </div>

        {loadError ? (
          <div className="flex flex-wrap items-center gap-3">
            <p role="alert" className="text-sm text-destructive">Je maandlasten konden niet worden geladen.</p>
            <Button type="button" variant="outline" onClick={() => { setLoadError(false); setLoadAttempt((attempt) => attempt + 1); }}>Opnieuw proberen</Button>
          </div>
        ) : !expenses ? (
          <p role="status" className="text-sm text-muted-foreground">Maandlasten laden…</p>
        ) : (
          <>
            <div aria-label="Reisscenario" role="group" className="grid grid-cols-2 gap-2">
              {scenarios.map(option => {
                const total = expenses.reduce((sum, expense) => sum + (included(expense, option) ? expense.amountCents : 0), 0);
                return <button key={option} type="button" aria-pressed={scenario === option} disabled={saving}
                  onClick={() => { setScenario(option); resetForm(); }}
                  className={`rounded-lg border p-3 text-left ${scenario === option ? 'border-red-700 bg-red-700 text-white' : 'border-neutral-300'}`}>
                  <span className="block text-sm">{option}</span>
                  <strong className="tabular-nums">{euros.format(total / 100)}</strong> <small>/ mnd</small>
                </button>;
              })}
            </div>
            <form onSubmit={save} className="space-y-2">
              <div className="flex flex-wrap items-end gap-3">
                <div className="min-w-[9rem] flex-1 space-y-1.5">
                  <Label htmlFor="travel-expense-name">Kostenpost</Label>
                  <Input ref={nameInput} id="travel-expense-name" value={name} maxLength={120} placeholder="Mobiel of ChatGPT" onChange={(event) => setName(event.target.value)} disabled={saving} required />
                </div>
                <div className="w-36 space-y-1.5">
                  <Label htmlFor="travel-expense-amount">Per maand (€)</Label>
                  <Input id="travel-expense-amount" inputMode="decimal" value={amount} placeholder="100,00" onChange={(event) => setAmount(event.target.value)} disabled={saving} required />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="travel-expense-scope">Meetellen bij</Label>
                  <select id="travel-expense-scope" className="block h-10 rounded-md border bg-background px-3 text-sm" value={scope} disabled={saving}
                    onChange={event => setScope(event.target.value as Scope)}>
                    {scopes.map(option => <option key={option}>{option}</option>)}
                  </select>
                </div>
                <div className="flex gap-2">
                  <Button type="submit" disabled={saving}>{editingId ? 'Opslaan' : 'Toevoegen'}</Button>
                  {editingId && <Button type="button" variant="outline" disabled={saving} onClick={resetForm}>Annuleren</Button>}
                </div>
              </div>
              {formError && !toDelete && <p role="alert" className="text-sm text-destructive">{formError}</p>}
            </form>

            {visibleExpenses.length > 0 && (
              <ul className="divide-y border-y">
                {visibleExpenses.map((expense) => (
                  <li key={expense.id} className="flex flex-wrap items-center gap-x-3 py-1.5 text-sm">
                    <span className="min-w-0 flex-1 break-words">{expense.name}<small className="block text-muted-foreground">{expenseScope(expense)}</small></span>
                    <span className="tabular-nums">{euros.format(expense.amountCents / 100)}</span>
                    <div className="flex">
                      <Button type="button" variant="ghost" size="icon" aria-label={`${expense.name} bewerken`} disabled={saving} onClick={() => edit(expense)}><Pencil className="h-4 w-4" /></Button>
                      <Button type="button" variant="ghost" size="icon" aria-label={`${expense.name} verwijderen`} disabled={saving} onClick={() => { setFormError(''); setToDelete(expense); }}><Trash2 className="h-4 w-4" /></Button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}

        <AlertDialog open={Boolean(toDelete)} onOpenChange={(open) => { if (!open && !saving) { setToDelete(null); setFormError(''); } }}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Kostenpost verwijderen?</AlertDialogTitle>
              <AlertDialogDescription>Verwijder {toDelete?.name} uit {toDelete && expenseScope(toDelete) === 'Altijd' ? 'beide scenario’s' : 'dit scenario'}.</AlertDialogDescription>
            </AlertDialogHeader>
            {formError && toDelete && <p role="alert" className="text-sm text-destructive">{formError}</p>}
            <AlertDialogFooter>
              <AlertDialogCancel disabled={saving}>Annuleren</AlertDialogCancel>
              <Button type="button" variant="destructive" disabled={saving} onClick={() => { if (toDelete) void changeExpense({ removeId: toDelete.id }); }}>Verwijderen</Button>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </CardContent>
    </Card>
  );
}

const needScoreSchema = z.number().int().min(1).max(10).nullish();
const needScores = Array.from({ length: 10 }, (_, index) => index + 1);
const hierarchySchema = z.array(z.object({
  id: z.string(), name: z.string(), meaning: z.string().optional(), essay: z.string().optional(),
  universalNeedScore: needScoreSchema,
}));
type RankedValue = z.infer<typeof hierarchySchema>[number];
const startingValues = [
  [
    "Autonomy",
    "I choose what deserves my effort and how I go about it."
  ],
  [
    "Growth",
    "I want to become more capable and see something I care about get better through my effort."
  ],
  [
    "Freedom",
    "I want enough room in my time, money, and commitments to leave, stay, travel, or change direction."
  ],
  [
    "Deep connection",
    "I want a few people I can be fully honest with, understand deeply, and grow alongside."
  ],
  [
    "Absorption",
    "I want to spend part of my ordinary days so engaged in what I’m doing that I stop thinking about what comes next."
  ],
  [
    "Compassion",
    "It matters to me that someone’s day gets easier, especially when I recognize the burden they’re carrying."
  ],
  [
    "Creation",
    "I like making something exist that I wish already existed. Calvora and my van both belong here."
  ],
  [
    "Curiosity",
    "I want to understand how things work, especially people, psychology, and technology, even when the answer has no immediate use."
  ],
  [
    "Exploration",
    "I want to experience places firsthand, walk unfamiliar trails, and see what I discover while I’m there."
  ],
  [
    "Wealth building",
    "I want to keep some of what I earn and build capital that gives me more choices over time."
  ]
].map(([name, meaning]) => ({
  id: 'initial-' + name.toLowerCase().replace(/ /g, '-'), name, meaning,
}));

function readHierarchy(data: Record<string, unknown>) {
  const rows = hierarchySchema.parse(data.valuesHierarchy ?? []);
  if (data.valuesHierarchyVersion === 1) return rows;
  const normalize = (name: string) => name.trim().toLowerCase();
  const existing = new Set(rows.map(row => normalize(row.name)));
  return [
    ...rows.map(row => {
      const initial = startingValues.find(value => normalize(value.name) === normalize(row.name));
      return initial ? { ...initial, ...row } : row;
    }),
    ...startingValues.filter(value => !existing.has(normalize(value.name))),
  ];
}

function ValuesPanel({ firestore, uid }: { firestore: Firestore; uid: string }) {
  const ref = useMemo(() => doc(firestore, 'users', uid), [firestore, uid]);
  const [rows, setRows] = useState<RankedValue[] | null>(null);
  const [name, setName] = useState('');
  const [meaning, setMeaning] = useState('');
  const [essay, setEssay] = useState('');
  const [editing, setEditing] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => onSnapshot(ref, snapshot => {
    try {
      setRows(readHierarchy(snapshot.data() ?? {}));
    } catch {
      setRows(null);
      setError('Waarden konden niet worden gelezen.');
    }
  }, () => setError('Waarden konden niet worden geladen.')), [ref]);

  async function update(transform: (items: RankedValue[]) => RankedValue[]) {
    setError('');
    setBusy(true);
    try {
      await runTransaction(firestore, async tx => {
        const snapshot = await tx.get(ref);
        const items = readHierarchy(snapshot.data() ?? {});
        tx.set(ref, { valuesHierarchy: transform(items), valuesHierarchyVersion: 1 }, { merge: true });
      });
      return true;
    } catch {
      setError('Opslaan mislukt. Probeer opnieuw.');
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    const value = name.trim();
    if (!value || busy) return;
    const item = { id: editing ?? crypto.randomUUID(), name: value, meaning: meaning.trim(), essay: essay.trim() };
    if (await update(items => {
      if (!editing) return [...items, item];
      if (!items.some(row => row.id === editing)) throw new Error('removed');
      return items.map(row => row.id === editing ? { ...row, ...item } : row);
    })) {
      setName('');
      setMeaning('');
      setEssay('');
      setEditing(null);
      input.current?.focus();
    }
  }

  function move(id: string, direction: number) {
    void update(items => {
      const from = items.findIndex(row => row.id === id);
      const to = from + direction;
      if (from >= 0 && to >= 0 && to < items.length)
        [items[from], items[to]] = [items[to], items[from]];
      return items;
    });
  }

  function rateNeed(id: string, selection: string) {
    void update(items => {
      const score = needScoreSchema.parse(selection === 'unrated' ? null : Number(selection));
      if (!items.some(row => row.id === id)) throw new Error('removed');
      return items.map(row => row.id === id ? { ...row, universalNeedScore: score } : row);
    });
  }

  return <Card><CardContent className="space-y-4 p-4 sm:p-6">
    <h2 className="font-semibold">Mijn waarden</h2>
    <form onSubmit={submit} className="flex flex-wrap gap-2">
      <Input ref={input} className="min-w-32 flex-1" aria-label="Waarde" placeholder="Bijv. autonomie" maxLength={120} value={name} onChange={e => setName(e.target.value)} disabled={busy || !rows} />
      <Button disabled={busy || !rows || !name.trim()} type="submit">{editing ? 'Opslaan' : <><Plus size={16} /> Toevoegen</>}</Button>
      {editing && <Button type="button" variant="outline" disabled={busy} onClick={() => { setEditing(null); setName(''); setMeaning(''); setEssay(''); }}>Annuleren</Button>}
      {(editing || name.trim()) && <div className="grid w-full gap-2">
        <label className="grid gap-1 text-sm">Betekenis<textarea className="rounded-md border bg-background p-2" rows={2} value={meaning} disabled={busy} onChange={e => setMeaning(e.target.value)} /></label>
        <label className="grid gap-1 text-sm">Mijn reflectie<textarea className="min-h-32 rounded-md border bg-background p-2" value={essay} disabled={busy} onChange={e => setEssay(e.target.value)} /></label>
      </div>}
    </form>
    {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
    {!rows && !error && <p role="status">Laden…</p>}
    <ol className="divide-y">{rows?.map((row, index) => <li key={row.id} className="flex flex-wrap items-center gap-1 py-2">
      <span className="w-6 font-semibold tabular-nums text-red-600">{index + 1}</span>
      <span className="min-w-20 flex-1 break-words font-semibold">{row.name}</span>
      <div className="flex">
        <Button variant="ghost" size="icon" aria-label={row.name + ' hoger'} disabled={busy || index === 0} onClick={() => move(row.id, -1)}><ArrowUp size={16}/></Button>
        <Button variant="ghost" size="icon" aria-label={row.name + ' lager'} disabled={busy || index === rows.length - 1} onClick={() => move(row.id, 1)}><ArrowDown size={16}/></Button>
        <Button variant="ghost" size="icon" aria-label={row.name + ' bewerken'} disabled={busy} onClick={() => { setEditing(row.id); setName(row.name); setMeaning(row.meaning ?? ''); setEssay(row.essay ?? ''); input.current?.focus(); }}><Pencil size={16}/></Button>
        <Button variant="ghost" size="icon" aria-label={row.name + ' verwijderen'} disabled={busy} onClick={async () => {
          if (window.confirm('Verwijder ' + row.name + '?') && await update(items => items.filter(item => item.id !== row.id)) && editing === row.id) { setEditing(null); setName(''); setMeaning(''); setEssay(''); }
        }}><Trash2 size={16}/></Button>
      </div>
      {row.meaning && <p className="w-full whitespace-pre-wrap break-words text-sm">{row.meaning}</p>}
      <div className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 py-1 text-sm">
        <Label htmlFor={'need-score-' + row.id}>Universele menselijke behoefte</Label>
        <Select value={String(row.universalNeedScore ?? 'unrated')} disabled={busy} onValueChange={value => rateNeed(row.id, value)}>
          <SelectTrigger id={'need-score-' + row.id} className="w-auto gap-2" aria-label={'Universele menselijke behoefte volgens jou voor ' + row.name}>
            <SelectValue>{row.universalNeedScore == null ? 'Geen score' : row.universalNeedScore + ' / 10'}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="unrated">Geen score</SelectItem>
            {needScores.map(score => <SelectItem key={score} value={String(score)}>
              {score}{score === 1 && ' · Nauwelijks'}{score === 10 && ' · Heel sterk'}
            </SelectItem>)}
          </SelectContent>
        </Select>
      </div>
      {row.essay && <details className="w-full text-sm"><summary className="cursor-pointer">Mijn reflectie</summary><p className="mt-2 whitespace-pre-wrap break-words">{row.essay}</p></details>}
    </li>)}</ol>
  </CardContent></Card>;
}

export default function PersonalFinancePage() {
  const path = usePathname();
  const tab = personalTabs.find(([, , href]) => href === path.replace(/\/$/, '')) ?? personalTabs[0];
  const router = useRouter();
  const { user, isUserLoading } = useUser();
  const firestore = useFirestore();

  useEffect(() => {
    if (!isUserLoading && !user) router.replace('/login');
  }, [isUserLoading, router, user]);

  if (!user || !firestore) return <main className="p-6 text-sm">Sessie controleren…</main>;

  return (
    <div className="app-shell min-h-screen bg-black text-white [--primary:0_74%_43%] [--primary-foreground:0_0%_100%] [--ring:0_74%_43%]">
      <AppNavigation />
      <DashboardHeader user={user} title="Personal" />
      <main className="mx-auto w-full max-w-5xl px-4 pb-24 pt-4 md:px-6 md:pt-6">
        <PersonalTabs active={tab[0]} />
        <div className="space-y-4">
          {tab[0] === 'widgets' ? <WidgetSettings key={user.uid} user={user}/> : <Planner key={user.uid} db={firestore} uid={user.uid} tab={tab[1]} />}
          {tab[0] === 'expenses' && <details className="rounded-lg border p-3"><summary>Oorspronkelijke reisbegroting</summary><TravelBudget firestore={firestore} uid={user.uid} /></details>}
          {tab[0] === 'values' && <ValuesPanel firestore={firestore} uid={user.uid} />}
        </div>
      </main>
    </div>
  );
}
