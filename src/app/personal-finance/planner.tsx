'use client';
import { useEffect, useState, type ReactNode } from 'react';
import { getAuth } from 'firebase/auth';
import { doc, getDoc, type Firestore } from 'firebase/firestore';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import {
  templates,
  fromTemplate,
  projectedWorth,
  planningMetrics,
  initial,
  newExpense,
  states,
  simulate,
  lifestyle,
  vehicle,
  compareVan,
  invest,
  dailyRate,
  monthly,
  runway,
  overlap,
  bounds,
  dayMs,
  type Scenario,
  type Profile,
  type Period,
  type Expense,
  type State,
  type Stay,
} from '@/lib/finance/planner';

const euro = (n: number) =>
  Number.isFinite(n)
    ? n.toLocaleString('nl-NL', {
        style: 'currency',
        currency: 'EUR',
        maximumFractionDigits: 0,
      })
    : '—';
const num = (n: number) =>
  Number.isFinite(n)
    ? n.toLocaleString('nl-NL', { maximumFractionDigits: 1 })
    : 'Onbegrensd';
const months = [
  'jan',
  'feb',
  'mrt',
  'apr',
  'mei',
  'jun',
  'jul',
  'aug',
  'sep',
  'okt',
  'nov',
  'dec',
];
const grid = 'grid gap-3 min-[430px]:grid-cols-2 md:grid-cols-3';
const selectClass =
  'block w-full min-w-0 rounded-md border bg-background px-2 py-2 text-foreground';
function Box({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Card>
      <CardContent className="min-w-0 space-y-3 p-4">
        <h2 className="font-semibold">{title}</h2>
        {children}
      </CardContent>
    </Card>
  );
}
function Details({ title, children }: { title: string; children: ReactNode }) {
  return (
    <details className="rounded-md border p-3">
      <summary className="cursor-pointer font-medium">{title}</summary>
      <div className="mt-3 space-y-3">{children}</div>
    </details>
  );
}
function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block min-w-0 space-y-1 text-sm">
      <span>{label}</span>
      {children}
    </label>
  );
}
function Pick({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: (string | [string, string])[];
  onChange: (v: string) => void;
}) {
  return (
    <Field label={label}>
      <select
        aria-label={label}
        className={selectClass}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      >
        {options.map((o) => {
          const [id, name] = typeof o === 'string' ? [o, o] : o;
          return (
            <option key={id} value={id}>
              {name}
            </option>
          );
        })}
      </select>
    </Field>
  );
}
function NumberField({
  label,
  value,
  onChange,
  max,
  min = 0,
  step = 'any',
}: {
  label: string;
  value: number;
  onChange: (v: number) => void;
  max?: number;
  min?: number;
  step?: string;
}) {
  return (
    <Field label={label}>
      <Input
        type="number"
        step={step}
        min={min}
        max={max}
        value={value}
        onChange={(e) => {
          const n = Number(e.target.value);
          if (Number.isFinite(n) && n >= min && (max === undefined || n <= max))
            onChange(n);
        }}
      />
    </Field>
  );
}
function Check({
  label,
  value,
  onChange,
}: {
  label: string;
  value: boolean;
  onChange: (b: boolean) => void;
}) {
  return (
    <label className="flex items-center gap-2 text-sm">
      <input
        type="checkbox"
        checked={value}
        onChange={(e) => onChange(e.target.checked)}
      />
      {label}
    </label>
  );
}
function Metrics({ rows }: { rows: [string, string][] }) {
  return (
    <dl className="grid grid-cols-2 gap-2 md:grid-cols-3">
      {rows.map(([k, v]) => (
        <div key={k} className="min-w-0 rounded-md bg-muted p-2">
          <dt className="text-xs text-muted-foreground">{k}</dt>
          <dd className="break-words font-semibold tabular-nums">{v}</dd>
        </div>
      ))}
    </dl>
  );
}
function Bars({ items }: { items: [string, number][] }) {
  const scale = Math.max(1, ...items.map((i) => Math.abs(i[1])));
  return (
    <div className="space-y-1">
      {items.map(([key, value], i) => (
        <div
          key={i}
          className="grid grid-cols-[minmax(3rem,1fr)_2fr_auto] items-center gap-2 text-xs"
        >
          <span>{key}</span>
          <div className="rounded bg-muted">
            <div
              className={
                value < 0
                  ? 'h-2 rounded bg-red-700'
                  : 'h-2 rounded bg-foreground/70'
              }
              style={{ width: (Math.abs(value) / scale) * 100 + '%' }}
            />
          </div>
          <span>{euro(value)}</span>
        </div>
      ))}
    </div>
  );
}
const vehicleLabels = {
  price: 'Aankoopprijs',
  conversion: 'Ombouw',
  resale: 'Restwaarde na looptijd',
  years: 'Eigendom (jaren)',
  tax: 'Wegenbelasting / maand',
  insurance: 'Verzekering / maand',
  maintenance: 'Onderhoudsreserve / maand',
  repair: 'Reparatiereserve / maand',
  inspection: 'APK / jaar',
  tyres: 'Banden / jaar',
  litres: 'Verbruik (l/100 km)',
  km: 'Kilometers bij 12 reismaanden',
  privateDriving: 'Privékilometers (% van reisgebruik)',
  businessDriving: 'Zakelijke kilometers (% van reisgebruik)',
  overrideDepreciation: 'Afschrijving €/jaar (0 = op basis van restwaarde)',
  diesel: 'Diesel (€/liter)',
  internet: 'Starlink op reis / maand',
  parking: 'Stalling / maand',
  storedInsurance: 'Stallingsverzekering / maand',
  suspension: 'Schorsing / volledig jaar',
  opportunity: 'Alternatief rendement (%)',
  interest: 'Financieringsrente (€ / jaar)',
  lease: 'Lease / maand',
  minimum: 'Minimumlease (maanden)',
  deposit: 'Terugbetaalbare borg',
  housingSaving: 'Bespaard verblijf / actieve maand',
};
const moneyLabels = {
  capital: 'Liquide middelen',
  debt: 'Aflossen schulden',
  incoming: 'Verwachte ontvangsten',
  liability: 'Openstaande belasting',
  emergency: 'Noodreserve',
  passive: 'Passief inkomen / maand',
  goal: 'Spaardoel',
  netTarget: 'Verwachte nettowinst over gekozen werkweken',
  rate: 'Uurtarief excl. btw',
  hours: 'Uren / werkdag',
  days: 'Werkdagen / week vanaf maandag',
  weeks: 'Werkweken voor berekening',
  daily: 'Dagomzet vaste prijs excl. btw',
  monthly: 'Maandomzet excl. btw',
  operating: 'Extra bedrijfskosten / werkmaand',
  tax: 'Geschatte inkomstenbelasting (%)',
  vat: 'Btw op omzet (%)',
  travel: 'Reisduur (maanden)',
};
const invLabels = {
  initial: 'Begininleg',
  monthly: 'Inleg per maand',
  annual: 'Extra jaarinleg',
  growth: 'Verwacht totaalrendement (%)',
  inflation: 'Inflatie (%)',
  fees: 'Jaarlijkse kosten (%)',
  tax: 'Belasting op rendement (%)',
  yield: 'Jaarlijkse uitkering (% vermogen)',
  fixedDistribution: 'Vaste bruto jaaruitkering (€; 0 = percentage)',
  years: 'Looptijd (jaren)',
};
function Numbers<T extends Record<string, number>>({
  values,
  labels,
  change,
}: {
  values: T;
  labels: Record<keyof T, string>;
  change: (v: T) => void;
}) {
  return (
    <div className={grid}>
      {(Object.keys(values) as (keyof T)[]).map((k) => (
        <NumberField
          key={String(k)}
          label={labels[k]}
          value={values[k]}
          min={k === 'growth' ? -99 : k === 'years' ? 1 : 0}
          max={
            k === 'days'
              ? 7
              : ['tax', 'vat', 'yield'].includes(String(k)) &&
                  labels[k].includes('%')
                ? 100
                : k === 'years'
                  ? 100
                  : undefined
          }
          onChange={(v) =>
            change({
              ...values,
              [k]: ['days', 'years'].includes(String(k)) ? Math.floor(v) : v,
            })
          }
        />
      ))}
    </div>
  );
}
type Saved = { id: string; rev: number; data: Scenario };
async function requestPlans(db: Firestore, options: RequestInit = {}) {
  const token = await getAuth(db.app).currentUser?.getIdToken();
  return fetch('/api/personal-finance', {
    ...options,
    cache: 'no-store',
    headers: {
      authorization: 'Bearer ' + token,
      'Content-Type': 'application/json',
    },
  });
}
export function Planner({
  db,
  uid,
  tab,
}: {
  db: Firestore;
  uid: string;
  tab: string;
}) {
  const [template, chooseTemplate] = useState('0');
  const [saved, setSaved] = useState<Saved[]>([]),
    [s, set] = useState<Scenario | null>(null),
    [id, setId] = useState(''),
    [rev, setRev] = useState(0),
    [dirty, mark] = useState(false),
    [busy, lock] = useState(false),
    [error, fail] = useState(''),
    [ready, setReady] = useState(false);
  const [legacy, setLegacy] = useState<Parameters<typeof initial>[0]>(),
    [loaded, loadedLegacy] = useState(false);
  useEffect(() => {
    let live = true;
    getDoc(doc(db, 'users', uid))
      .then((snap) => {
        if (live) {
          setLegacy(snap.data()?.travelMonthlyExpenses);
          loadedLegacy(true);
        }
      })
      .catch(() => fail('Reisbegroting laden mislukt.'));
    void requestPlans(db)
      .then(async (response) => {
        if (!response.ok) throw Error();
        const docs: Saved[] = await response.json();
        if (live) {
          setSaved(docs);
          setReady(true);
        }
      })
      .catch(() => {
        if (live)
          fail(
            'Scenario’s laden mislukt. Vernieuw de pagina om opnieuw te proberen.',
          );
      });
    return () => {
      live = false;
    };
  }, [db, uid]);
  useEffect(() => {
    if (!ready || !loaded || s) return;
    const first =
      saved.find(
        (x) => x.id === localStorage.getItem('finance-active-' + uid),
      ) ?? saved[0];
    if (first) {
      set(first.data);
      setRev(first.rev);
      setId(first.id);
    } else {
      set(initial(legacy));
      setId(crypto.randomUUID());
      mark(true);
    }
  }, [ready, loaded, s, saved, legacy, uid]);
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);
  async function persist() {
    if (!s) return false;
    lock(true);
    fail('');
    try {
      const response = await requestPlans(db, {
        method: 'PUT',
        body: JSON.stringify({ id, rev, data: s }),
      });
      if (!response.ok) {
        const problem = await response.json();
        throw Error(problem.error || 'Opslaan mislukt.');
      }
      setSaved((prev) => [
        ...prev.filter((x) => x.id !== id),
        { id, rev: rev + 1, data: s },
      ]);
      setRev(rev + 1);
      mark(false);
      localStorage.setItem('finance-active-' + uid, id);
      return true;
    } catch (e) {
      fail(e instanceof Error ? e.message : 'Opslaan mislukt.');
      return false;
    } finally {
      lock(false);
    }
  }
  if (tab === 'Waarden') return null;
  if (!s) return <p role="status">{error || 'Simulaties laden…'}</p>;
  const scenario = s;
  function update(next: Scenario) {
    set(next);
    mark(true);
  }
  function patch<K extends keyof Scenario>(key: K, value: Scenario[K]) {
    update({ ...scenario, [key]: value });
  }
  async function switchTo(next: string) {
    if (dirty && !(await persist())) return;
    const item = saved.find((x) => x.id === next);
    if (item) {
      set(item.data);
      setId(next);
      setRev(item.rev);
      mark(false);
      localStorage.setItem('finance-active-' + uid, next);
    }
  }
  const options = saved.map(
    (x) => [x.id, x.id === id ? s.name : x.data.name] as [string, string],
  );
  if (!options.some((o) => o[0] === id)) options.push([id, s.name]);
  const result = simulate(s),
    t = result.total,
    m = s.money,
    inv = s.investment,
    p = s.profiles.find((x) => x.id === s.base) ?? s.profiles[0],
    date = s.year + '-01-01',
    base = lifestyle(s, p, p.id, date).total,
    em = s.profiles.find((x) => x.id === 'emergency') ?? p;
  const metrics = planningMetrics(s),
    { available, burn, life, required, goalDays } = metrics;
  const initialCapital =
    metrics.opening +
    (!s.buy && t.owned + t.stored > 0 ? vehicle(s, 'Privé').upfront : 0);
  const comparisons = [
    ...saved.filter((x) => x.id !== id),
    { id, data: s, rev },
  ].map((x) => ({ data: x.data, r: simulate(x.data) }));
  return (
    <fieldset disabled={busy} className="min-w-0 space-y-4">
      <Box title="Actief scenario">
        <div className={grid}>
          <Pick
            label="Simulatie"
            value={id}
            options={options}
            onChange={(v) => void switchTo(v)}
          />
          <Field label="Scenarionaam">
            <Input
              value={s.name}
              onChange={(e) => patch('name', e.target.value)}
            />
          </Field>
          <Pick
            label="Verwachting"
            value={s.variant}
            options={Object.keys(s.variants)}
            onChange={(v) => patch('variant', v as Scenario['variant'])}
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            disabled={!dirty || !s.name.trim()}
            onClick={() => void persist()}
          >
            Opslaan
          </Button>
          <small>{dirty ? 'Niet opgeslagen' : 'Opgeslagen'}</small>
          {['Nieuw', 'Dupliceren'].map((label) => (
            <Button
              key={label}
              variant="outline"
              onClick={async () => {
                if (
                  dirty &&
                  !(label === 'Dupliceren' && error) &&
                  !(await persist())
                )
                  return;
                set(
                  label === 'Nieuw'
                    ? fromTemplate(Number(template), legacy, s.year)
                    : { ...structuredClone(s), name: s.name + ' · kopie' },
                );
                setId(crypto.randomUUID());
                setRev(0);
                mark(true);
                fail('');
              }}
            >
              {label}
            </Button>
          ))}
        </div>
        <Details title="Startpunt voor een nieuw scenario">
          <Pick
            label="Voorbeeldplan"
            value={template}
            options={templates.map((v, i) => [String(i), v])}
            onChange={chooseTemplate}
          />
        </Details>
        {error && <p role="alert">{error}</p>}
      </Box>
      {tab === 'Overzicht' && (
        <>
          <Box title="Jaaroverzicht">
            <Metrics
              rows={[
                ['Liquide middelen', euro(m.capital)],
                ['Nettovermogen bij aanvang', euro(initialCapital)],
                ['Maandlasten basisprofiel', euro(base)],
                [
                  'Jaarlasten incl. reserveringen',
                  euro(
                    t.business +
                      t.personal +
                      t.housing +
                      t.vehicle +
                      t.reserve +
                      t.tax,
                  ),
                ],
                ['Jaaromzet excl. btw', euro(t.income)],
                ['Vrije besparing', euro(t.net)],
                ['Kapitaal einde jaar', euro(result.capital)],
                ['Financiële ruimte', num(life) + ' mnd'],
                ['Benodigde werkdagen', num(required)],
                ['Geplande reisdagen', num(t.travel)],
                ['Reismaanden', num(t.travel / 30.4375)],
                ['Voertuig incl. reserves', euro(t.vehicle + t.reserve)],
                ['Spaardoel', euro(m.goal)],
                [
                  'Nog te sparen einde jaar',
                  euro(Math.max(0, m.goal - result.capital)),
                ],
              ]}
            />
            <progress
              className="w-full accent-red-700"
              value={Math.max(0, result.capital)}
              max={m.goal || 1}
            />
            <small>
              Inclusief de geschatte beginwaarde van een al aanwezige eigen bus.
            </small>
          </Box>
          <Box title="Kapitaal per maand">
            <Bars items={result.months.map((r, i) => [months[i], r.capital])} />
          </Box>
          <Box title="Verdeling jaarlasten">
            <Bars
              items={Object.entries({
                Zakelijk: t.business,
                Privé: t.personal,
                Verblijf: t.housing,
                Voertuig: t.vehicle,
                Reserveringen: t.reserve,
                Belasting: t.tax,
              })}
            />
          </Box>
          <Box title="Werk, spaardoel en financiële ruimte">
            <Pick
              label="Inkomstenmodel"
              value={s.model}
              options={['Uurtarief', 'Vaste dagomzet', 'Maandomzet']}
              onChange={(v) => patch('model', v)}
            />
            <Pick
              label="Werkprofiel voor spaardoel en minimumwerkdagen"
              value={s.workProfile}
              options={profileOptions(s)}
              onChange={(v) => patch('workProfile', v)}
            />
            <Details title="Kapitaal en werkaannames">
              <Numbers
                values={m}
                labels={moneyLabels}
                change={(v) => patch('money', v)}
              />
            </Details>
            <Check
              label="Noodreserve apart houden"
              value={s.protect}
              onChange={(v) => patch('protect', v)}
            />
            <Metrics
              rows={[
                [
                  'Omzet gekozen werkweken',
                  euro(dailyRate(s) * m.days * m.weeks),
                ],
                ['Netto gekozen werkweken', euro(metrics.chosenNet)],
                ...(m.netTarget
                  ? [
                      [
                        'Verschil met nettoverwachting',
                        euro(metrics.chosenNet - m.netTarget),
                      ] as [string, string],
                    ]
                  : []),
                ['Winst vóór belasting', euro(t.income - t.deductible)],
                ['Btw over omzet', euro(t.vat)],
                ['Belastingreserve', euro(t.tax)],
                [
                  'Netto bedrijfsinkomen',
                  euro(t.income - t.deductible - t.tax),
                ],
                ['Werkdagen tot doel', num(goalDays)],
                ['Werkweken tot doel', num(goalDays / (m.days || 0))],
                [
                  'Werkmaanden tot doel',
                  num(((goalDays / (m.days || 0)) * 12) / 52),
                ],
                ['Kapitaal na reis', euro(available - m.travel * burn)],
                [
                  'Werk hervatten vanaf',
                  life < 1200
                    ? new Date(
                        Date.UTC(s.year, 0, 1) + life * 30.4375 * dayMs,
                      ).toLocaleDateString('nl-NL', { timeZone: 'UTC' })
                    : 'Geen datum',
                ],
                [
                  'Noodbudget per maand',
                  euro(lifestyle(s, em, em.id, date).total),
                ],
                [
                  'Noodbudget looptijd',
                  num(
                    runway(
                      available,
                      lifestyle(s, em, em.id, date).total - metrics.passive,
                    ),
                  ) + ' mnd',
                ],
                [
                  'Reisruimte bij werkrooster',
                  num(
                    Math.max(0, 100 - (required / (52 * m.days || 1)) * 100),
                  ) + '%',
                ],
                [
                  'Duurzaam jaarbudget reizen',
                  euro(
                    Math.max(
                      0,
                      t.net +
                        result.months.reduce((a, r) => a + r.travelSpend, 0),
                    ),
                  ),
                ],
              ]}
            />
            <small>
              Werkdagen gebruiken je werkrooster, werkprofiel en geschatte
              belasting. Het reisbudget is wat overblijft na de kosten van
              werkperioden en reserveringen.
            </small>
          </Box>
        </>
      )}
      {tab === 'Maandlasten' && <Costs key={id} s={s} change={update} />}
      {tab === 'Jaarplanning' && <Plan key={id} s={s} change={update} />}
      {tab === "Scenario's" && (
        <>
          <Profiles s={s} change={update} />
          <Van s={s} change={update} />
          <Box title="Verwachtingen">
            <Numbers
              values={s.variants[s.variant]}
              labels={{
                income: 'Omzet (% van basis)',
                maintenance: 'Onderhoud (% van basis)',
                unexpected: 'Onvoorzien / maand',
              }}
              change={(v) =>
                patch('variants', { ...s.variants, [s.variant]: v })
              }
            />
          </Box>
        </>
      )}
      {(tab === "Scenario's" || tab === 'Overzicht') && (
        <Box title="Scenariovergelijking">
          <Bars items={comparisons.map((x) => [x.data.name, x.r.total.net])} />
          <Details title="Jaarcijfers en vermogen bij herhaling van dit jaarplan">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr>
                    <th>Per scenario</th>
                    {comparisons.map((x, i) => (
                      <th className="min-w-32 p-2" key={i}>
                        {x.data.name}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {comparisonRows(comparisons).map(([label, values]) => (
                    <tr key={label} className="border-t">
                      <th className="p-2">{label}</th>
                      {values.map((v, i) => (
                        <td key={i}>{v}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Details>
        </Box>
      )}
      {tab === 'Investeringen' && (
        <Box title="Beleggingsplan">
          <Numbers
            values={inv}
            labels={invLabels}
            change={(v) => patch('investment', v)}
          />
          <InvestmentResult s={s} cost={base} />
        </Box>
      )}
    </fieldset>
  );
}
type Editor = { s: Scenario; change: (s: Scenario) => void };
function profileOptions(s: Scenario): [string, string][] {
  return s.profiles.map((p) => [p.id, p.name]);
}
function Costs({ s, change }: Editor) {
  const [edit, setEdit] = useState(''),
    [confirm, ask] = useState('');
  function write(e: Expense) {
    change({ ...s, costs: s.costs.map((x) => (x.id === e.id ? e : x)) });
  }
  return (
    <Box title="Maandlasten van dit scenario">
      <Button
        onClick={() => {
          const e = newExpense('Nieuwe kostenpost');
          change({ ...s, costs: [...s.costs, e] });
          setEdit(e.id);
        }}
      >
        Kostenpost toevoegen
      </Button>
      {s.costs.map((e) => (
        <div key={e.id} className="space-y-2 border-t pt-3">
          <button
            className="flex w-full justify-between gap-3 text-left"
            aria-expanded={edit === e.id}
            onClick={() => setEdit(edit === e.id ? '' : e.id)}
          >
            <span>
              {e.name}
              <small className="block text-muted-foreground">
                {!e.active
                  ? 'Inactief'
                  : e.profiles.length
                    ? e.profiles
                        .map((id) => s.profiles.find((p) => p.id === id)?.name)
                        .join(', ')
                    : 'Alle profielen'}
              </small>
            </span>
            <strong>{euro(monthly(e))}/mnd</strong>
          </button>
          {edit === e.id && (
            <>
              <div className={grid}>
                <Field label="Naam">
                  <Input
                    value={e.name}
                    onChange={(v) => write({ ...e, name: v.target.value })}
                  />
                </Field>
                <Field label="Categorie">
                  <Input
                    list="finance-categories"
                    value={e.category}
                    onChange={(v) => write({ ...e, category: v.target.value })}
                  />
                </Field>
                <NumberField
                  label="Bedrag per betaling"
                  value={e.amount}
                  onChange={(amount) => write({ ...e, amount })}
                />
                <Pick
                  label="Betaalfrequentie"
                  value={e.frequency}
                  options={['Week', 'Maand', 'Kwartaal', 'Jaar']}
                  onChange={(v) =>
                    write({ ...e, frequency: v as Expense['frequency'] })
                  }
                />
                <Pick
                  label="Soort kosten"
                  value={e.kind}
                  options={['Vast', 'Variabel']}
                  onChange={(v) => write({ ...e, kind: v as Expense['kind'] })}
                />
                {(['start', 'end'] as const).map((k) => (
                  <Field key={k} label={k === 'start' ? 'Vanaf' : 'Tot en met'}>
                    <Input
                      type="date"
                      min={k === 'end' ? e.start : undefined}
                      max={k === 'start' ? e.end : undefined}
                      value={e[k]}
                      onChange={(v) => write({ ...e, [k]: v.target.value })}
                    />
                  </Field>
                ))}
                <Pick
                  label="Voertuigvoorwaarde"
                  value={e.state}
                  options={[['', 'Elke voertuigstatus'], ...states]}
                  onChange={(state) => write({ ...e, state })}
                />
                <Pick
                  label="Verblijfsvoorwaarde"
                  value={e.stay}
                  options={[
                    ['', 'Elk verblijf'],
                    'Bus',
                    'Appartement',
                    'Overig',
                  ]}
                  onChange={(stay) => write({ ...e, stay })}
                />
              </div>
              <Check
                label="Actief"
                value={e.active}
                onChange={(active) => write({ ...e, active })}
              />
              <Check
                label="Zakelijke kosten (excl. terugvorderbare btw)"
                value={e.business}
                onChange={(business) => write({ ...e, business })}
              />
              <Details title="Profielen · lege selectie geldt overal">
                {s.profiles.map((p) => (
                  <Check
                    key={p.id}
                    label={p.name}
                    value={e.profiles.includes(p.id)}
                    onChange={(checked) =>
                      write({
                        ...e,
                        profiles: checked
                          ? [...e.profiles, p.id]
                          : e.profiles.filter((id) => id !== p.id),
                      })
                    }
                  />
                ))}
              </Details>
              <Details title="Afwijkend maandbedrag per profiel">
                <div className={grid}>
                  {s.profiles
                    .filter(
                      (p) => !e.profiles.length || e.profiles.includes(p.id),
                    )
                    .map((p) => (
                      <Field key={p.id} label={p.name}>
                        <Input
                          type="number"
                          min="0"
                          step="0.01"
                          placeholder={String(monthly(e))}
                          value={e.overrides[p.id] ?? ''}
                          onChange={(event) => {
                            const overrides = { ...e.overrides },
                              raw = event.target.value;
                            if (raw === '') delete overrides[p.id];
                            else if (Number(raw) >= 0)
                              overrides[p.id] = Number(raw);
                            write({ ...e, overrides });
                          }}
                        />
                      </Field>
                    ))}
                </div>
              </Details>
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="outline"
                  onClick={() => {
                    const copy = {
                      ...e,
                      id: crypto.randomUUID(),
                      name: e.name + ' · kopie',
                      active: false,
                    };
                    change({ ...s, costs: [...s.costs, copy] });
                    setEdit(copy.id);
                  }}
                >
                  Dupliceren
                </Button>
                <Button
                  variant="outline"
                  onClick={() => {
                    if (confirm !== e.id) {
                      ask(e.id);
                      return;
                    }
                    change({
                      ...s,
                      costs: s.costs.filter((x) => x.id !== e.id),
                    });
                    ask('');
                  }}
                >
                  {confirm === e.id ? 'Definitief verwijderen' : 'Verwijderen'}
                </Button>
              </div>
            </>
          )}
        </div>
      ))}
      <datalist id="finance-categories">
        {[
          'Verblijf',
          'Voeding',
          'Abonnementen',
          'Vervoer',
          'Opslag',
          'Overig',
        ].map((v) => (
          <option key={v}>{v}</option>
        ))}
      </datalist>
    </Box>
  );
}
function ProfileFields({
  p,
  write,
}: {
  p: Profile;
  write: (v: Profile) => void;
}) {
  return (
    <div className={grid}>
      <Check
        label="Werken"
        value={p.work}
        onChange={(work) => write({ ...p, work })}
      />
      <Pick
        label="Voertuigstatus"
        value={p.state}
        options={[...states]}
        onChange={(v) => write({ ...p, state: v as State })}
      />
      <Pick
        label="Verblijf"
        value={p.stay}
        options={['Bus', 'Appartement', 'Overig']}
        onChange={(v) => write({ ...p, stay: v as Stay })}
      />
    </div>
  );
}
function Profiles({ s, change }: Editor) {
  return (
    <Box title="Leefstijlprofielen">
      <Pick
        label="Basisprofiel voor ongeplande dagen en looptijd"
        value={s.base}
        options={profileOptions(s)}
        onChange={(base) => change({ ...s, base })}
      />
      {s.profiles.map((p) => (
        <Details
          key={p.id}
          title={
            p.name +
            ' · ' +
            euro(lifestyle(s, p, p.id, s.year + '-01-01').total) +
            '/mnd'
          }
        >
          <Field label="Profielnaam">
            <Input
              value={p.name}
              onChange={(e) =>
                change({
                  ...s,
                  profiles: s.profiles.map((x) =>
                    x.id === p.id ? { ...x, name: e.target.value } : x,
                  ),
                })
              }
            />
          </Field>
          <dl className="divide-y text-sm">
            {lifestyle(s, p, p.id, s.year + '-01-01').lines.map((line, i) => (
              <div key={i} className="flex justify-between gap-2 py-1">
                <dt>{line.name}</dt>
                <dd>{euro(line.amount)}</dd>
              </div>
            ))}
          </dl>
          <ProfileFields
            p={p}
            write={(v) =>
              change({
                ...s,
                profiles: s.profiles.map((x) => (x.id === p.id ? v : x)),
              })
            }
          />
        </Details>
      ))}
      <Button
        onClick={() =>
          change({
            ...s,
            profiles: [
              ...s.profiles,
              {
                id: crypto.randomUUID(),
                name: 'Nieuw profiel',
                work: false,
                state: 'Geen',
                stay: 'Overig',
              },
            ],
          })
        }
      >
        Profiel toevoegen
      </Button>
    </Box>
  );
}
function Plan({ s, change }: Editor) {
  const [draft, setDraft] = useState<Period | null>(null),
    [error, fail] = useState('');
  const r = simulate(s),
    start = s.year + '-01-01',
    end = s.year + '-12-31';
  function submit() {
    if (!draft) return;
    if (
      !draft.start ||
      !draft.end ||
      draft.start < start ||
      draft.end > end ||
      draft.end < draft.start ||
      s.periods.some((p) => p.id !== draft.id && overlap(p, draft))
    ) {
      fail('Kies datums binnen het planjaar zonder overlap.');
      return;
    }
    change({
      ...s,
      periods: [...s.periods.filter((p) => p.id !== draft.id), draft].sort(
        (a, b) => a.start.localeCompare(b.start),
      ),
    });
    setDraft(null);
    fail('');
  }
  return (
    <Box title="Jaarplanning">
      <Field label="Planjaar">
        <Input
          type="number"
          defaultValue={s.year}
          key={s.year}
          onBlur={(e) => {
            const year = Number(e.target.value);
            if (!Number.isInteger(year) || year < 1900 || year > 2200) {
              e.target.value = String(s.year);
              return;
            }
            const shift = (d: string) =>
              year +
              d.slice(4, 8) +
              String(
                Math.min(+d.slice(8), bounds(year, +d.slice(5, 7) - 1)),
              ).padStart(2, '0');
            const periods = s.periods.map((p) => ({
              ...p,
              start: shift(p.start),
              end: shift(p.end),
            }));
            if (
              periods.some((p, i) =>
                periods.slice(i + 1).some((q) => overlap(p, q)),
              )
            ) {
              fail('Deze jaarwijziging leidt tot overlappende perioden.');
              return;
            }
            change({ ...s, year, periods });
            setDraft(null);
          }}
        />
      </Field>
      <Pick
        label="Ongeplande dagen"
        value={s.base}
        options={profileOptions(s)}
        onChange={(base) => change({ ...s, base })}
      />
      <div className="grid grid-cols-3 gap-1 sm:grid-cols-6">
        {months.map((name, i) => {
          const n = bounds(s.year, i);
          return (
            <div key={name} className="rounded border p-1 text-xs">
              {name}
              <div className="mt-1 flex h-3 overflow-hidden rounded bg-muted">
                {Array.from({ length: n }, (_, j) => {
                  const d = new Date(Date.UTC(s.year, i, j + 1))
                      .toISOString()
                      .slice(0, 10),
                    period = s.periods.find((p) => p.start <= d && d <= p.end);
                  return (
                    <i
                      key={j}
                      title={d + ' ' + (period?.name ?? 'Basisprofiel')}
                      style={{
                        flex: 1,
                        background: period
                          ? 'hsl(' +
                            s.profiles.findIndex(
                              (p) => p.id === period.profile,
                            ) *
                              55 +
                            ' 55% 45%)'
                          : undefined,
                      }}
                    />
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
      {s.periods.map((p) => {
        const v = r.byPeriod[p.id];
        return (
          <Details key={p.id} title={p.start + ' – ' + p.end + ' · ' + p.name}>
            {v && (
              <Metrics
                rows={[
                  ['Omzet', euro(v.income)],
                  ['Zakelijk', euro(v.business)],
                  ['Privé', euro(v.personal)],
                  ['Verblijf', euro(v.housing)],
                  ['Voertuig en reserves', euro(v.vehicle + v.reserve)],
                  ['Belasting', euro(v.tax)],
                  ['Besparing', euro(v.net)],
                  ['Resterend kapitaal', euro(r.closing[p.id])],
                ]}
              />
            )}
            <Button
              variant="outline"
              onClick={() => {
                setDraft({ ...p });
                fail('');
              }}
            >
              Bewerken
            </Button>{' '}
            <Button
              variant="outline"
              onClick={() =>
                change({
                  ...s,
                  periods: s.periods.filter((x) => x.id !== p.id),
                })
              }
            >
              Periode verwijderen
            </Button>
          </Details>
        );
      })}
      {draft ? (
        <div className="space-y-3 rounded border p-3">
          <Pick
            label="Profiel"
            value={draft.profile}
            options={profileOptions(s)}
            onChange={(id) => {
              const p = s.profiles.find((x) => x.id === id)!;
              setDraft({ ...draft, ...p, id: draft.id, profile: id });
            }}
          />
          <div className={grid}>
            {(['start', 'end'] as const).map((k) => (
              <Field key={k} label={k === 'start' ? 'Vanaf' : 'Tot en met'}>
                <Input
                  type="date"
                  min={start}
                  max={end}
                  value={draft[k]}
                  onChange={(e) => setDraft({ ...draft, [k]: e.target.value })}
                />
              </Field>
            ))}
          </div>
          <ProfileFields
            p={draft}
            write={(p) => setDraft({ ...draft, ...p })}
          />
          <Button onClick={submit}>Periode toepassen</Button>{' '}
          <Button variant="outline" onClick={() => setDraft(null)}>
            Annuleren
          </Button>
        </div>
      ) : (
        <Button
          onClick={() => {
            const p = s.profiles[0];
            setDraft({
              ...p,
              id: crypto.randomUUID(),
              profile: p.id,
              start,
              end: start,
            });
          }}
        >
          Periode toevoegen
        </Button>
      )}
      {error && <p role="alert">{error}</p>}
      <Bars items={r.months.map((v, i) => [months[i], v.capital])} />
    </Box>
  );
}
function Van({ s, change }: Editor) {
  const v = s.vehicle,
    c = s.comparison,
    w = c.work,
    e = c.europe,
    b = 12 - w - e,
    summary = compareVan(s, w, e, b),
    active = vehicle(s, 'Op reis'),
    stored = vehicle(s, 'Geschorst');
  let threshold = Infinity;
  for (let d = 0; d <= Math.floor(((12 - e) * 365) / 12); d++) {
    const work = (d * 12) / 365;
    if (compareVan(s, work, e, 12 - work - e).net >= 0) {
      threshold = d;
      break;
    }
  }
  return (
    <Box title="Eigen bus of lease">
      <Details title="Voertuig en financiering">
        <Numbers
          values={v}
          labels={vehicleLabels}
          change={(vehicle) => change({ ...s, vehicle })}
        />
      </Details>
      <Check
        label="Bus kopen bij aanvang jaarplan"
        value={s.buy}
        onChange={(buy) => change({ ...s, buy })}
      />
      <Check
        label="Aankoopsom en ombouw meenemen in kasvergelijking"
        value={s.includePurchase}
        onChange={(includePurchase) => change({ ...s, includePurchase })}
      />
      <div className={grid}>
        <NumberField
          label="Werkmaanden (één leaseperiode)"
          value={w}
          max={12 - e}
          onChange={(work) => change({ ...s, comparison: { ...c, work } })}
        />
        <NumberField
          label="Europese reismaanden"
          value={e}
          max={12 - w}
          onChange={(europe) => change({ ...s, comparison: { ...c, europe } })}
        />
      </div>
      <p className="text-sm">Buiten Europa en geschorst · {num(b)} maanden</p>
      <Metrics
        rows={[
          ['Actief op reis / maand', euro(active.cash)],
          [
            'Onderhoud en reparatiereserve / actieve maand',
            euro(active.reserve),
          ],
          ['Geschorst / maand', euro(stored.cash)],
          ['Investering vooraf', euro(active.upfront)],
          ['Afschrijving / maand', euro(active.depreciation)],
          ['Jaarlijkse kasuitgaven', euro(summary.cash)],
          ['Jaarlijkse reserveringen', euro(summary.reserves)],
          ['Economische jaarkosten', euro(summary.economic)],
          [
            'Economische kosten / km',
            w * vehicle(s, 'Zakelijk').km + e * active.km > 0
              ? (
                  summary.economic /
                  (w * vehicle(s, 'Zakelijk').km + e * active.km)
                ).toFixed(2) + ' €'
              : '—',
          ],
          ['Vermeden lease', euro(summary.lease)],
          ['Brandstof bij leasen', euro(summary.avoidedFuel)],
          ['Bespaard verblijf', euro(summary.housing)],
          ['Borg tijdelijk vast', euro(summary.deposit)],
          ['Netto kasbesparing na reserves', euro(summary.saving)],
          ['Economisch voordeel per jaar', euro(summary.net)],
          ['Economisch verschil na 5 jaar', euro(summary.net * 5)],
          [
            'Terugverdientijd',
            Number.isFinite(summary.payback)
              ? num(summary.payback) + ' jaar'
              : 'Niet bereikt',
          ],
          ['Kasvoordeel na 5 jaar (vóór verkoop)', euro(summary.five)],
          [
            'Omslagpunt economisch',
            Number.isFinite(threshold)
              ? num(threshold) + ' kalenderdagen werkperiode'
              : 'Niet bereikt',
          ],
          ...[1, 3, 5, 10].map(
            (y) =>
              [
                'Eigendomskosten ' + y + ' jaar',
                euro(summary.economic * y),
              ] as [string, string],
          ),
        ]}
      />
      <small>
        Meerjarige vergelijking bij gelijkblijvend gebruik en vervanging na de
        eigendomsduur. Reservebedragen benaderen toekomstige onderhoudsuitgaven.
      </small>
    </Box>
  );
}
function InvestmentResult({ s, cost }: { s: Scenario; cost: number }) {
  const v = invest(s, s.investment.years);
  return (
    <>
      <p className="text-sm">
        Projectie met een onzeker totaalrendement. Uitkeringen worden aan de
        portefeuille onttrokken.
      </p>
      <Metrics
        rows={[
          ['Verwacht eindvermogen', euro(v.balance)],
          ['Koopkracht vandaag', euro(v.real)],
          ['Netto uitgekeerd over looptijd', euro(v.distributions)],
          ['Verwachte uitkering per maand na looptijd', euro(v.passive)],
          ...[25, 50, 75, 100].map((p) => {
            let year = 0;
            while (
              year <= s.investment.years &&
              invest(s, year).passive <
                ((cost * p) / 100) * (1 + s.investment.inflation / 100) ** year
            )
              year++;
            return [
              p + '% maandlasten gedekt',
              year > s.investment.years
                ? 'Buiten looptijd'
                : year === 0
                  ? 'Bij aanvang'
                  : 'Jaar ' + year,
            ] as [string, string];
          }),
        ]}
      />
    </>
  );
}
function comparisonRows(
  items: { data: Scenario; r: ReturnType<typeof simulate> }[],
): [string, string[]][] {
  const rows = items.map(({ data: s, r }) => {
    const t = r.total,
      p = s.profiles.find((x) => x.id === s.base)!,
      cost = lifestyle(s, p, p.id, s.year + '-01-01').total,
      upfront = s.buy ? vehicle(s, 'Privé').upfront : 0;
    return {
      Jaaromzet: euro(t.income),
      'Jaarlasten incl. reserves': euro(
        t.business + t.personal + t.housing + t.vehicle + t.reserve + t.tax,
      ),
      'Startkapitaal incl. eventuele borg': euro(
        upfront + s.investment.initial + (t.lease > 0 ? s.vehicle.deposit : 0),
      ),
      Maandlasten: euro(cost),
      Jaarbesparing: euro(t.net),
      'Benodigde werkdagen': num(planningMetrics(s).required),
      Reisdagen: num(t.travel),
      Eindkapitaal: euro(r.capital),
      'Looptijd (maanden)': num(planningMetrics(s).life),
      ...Object.fromEntries(
        [1, 2, 3, 5, 10].map((y) => {
          return ['Vermogen na ' + y + ' jaar', euro(projectedWorth(s, r, y))];
        }),
      ),
    };
  });
  return Object.keys(rows[0]).map((key) => [
    key,
    rows.map((row) => (row as Record<string, string>)[key]),
  ]);
}
