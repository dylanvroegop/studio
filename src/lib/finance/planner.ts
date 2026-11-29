export const states = [
  'Geen',
  'Lease',
  'Zakelijk',
  'Privé',
  'Op reis',
  'Geschorst',
] as const;
export type State = (typeof states)[number];
export type Stay = 'Appartement' | 'Bus' | 'Overig';
export type Profile = {
  id: string;
  name: string;
  work: boolean;
  state: State;
  stay: Stay;
};
export type Period = Profile & { start: string; end: string; profile: string };
export type Expense = {
  id: string;
  name: string;
  category: string;
  amount: number;
  frequency: 'Maand' | 'Week' | 'Kwartaal' | 'Jaar';
  active: boolean;
  profiles: string[];
  overrides: Record<string, number>;
  start: string;
  end: string;
  kind: 'Vast' | 'Variabel';
  business: boolean;
  stay: string;
  state: string;
};
export const vehicleDefaults = {
  price: 20000,
  conversion: 0,
  resale: 10000,
  years: 5,
  tax: 100,
  insurance: 100,
  maintenance: 150,
  repair: 0,
  inspection: 0,
  tyres: 0,
  litres: 10,
  km: 21000,
  privateDriving: 20,
  businessDriving: 100,
  overrideDepreciation: 0,
  diesel: 2,
  internet: 100,
  parking: 90,
  storedInsurance: 25,
  suspension: 0,
  opportunity: 0,
  interest: 0,
  lease: 1500,
  minimum: 3,
  deposit: 0,
  housingSaving: 0,
};
export const moneyDefaults = {
  capital: 0,
  debt: 0,
  incoming: 0,
  liability: 0,
  emergency: 0,
  passive: 0,
  goal: 30000,
  netTarget: 0,
  rate: 60,
  hours: 10,
  days: 6,
  weeks: 6,
  daily: 600,
  monthly: 12000,
  operating: 0,
  tax: 30,
  vat: 21,
  travel: 4,
};
export const investmentDefaults = {
  initial: 0,
  monthly: 0,
  annual: 0,
  growth: 6,
  inflation: 2,
  fees: 0,
  tax: 0,
  yield: 0,
  fixedDistribution: 0,
  years: 10,
};
export const variants = {
  Realistisch: { income: 100, maintenance: 100, unexpected: 0 },
  Optimistisch: { income: 110, maintenance: 90, unexpected: 0 },
  Pessimistisch: { income: 80, maintenance: 150, unexpected: 150 },
};
export type Scenario = ReturnType<typeof initial>;
type Legacy = { id: string; name: string; amountCents: number; scope?: string };
export function newExpense(name: string, amount = 0): Expense {
  return {
    id: crypto.randomUUID(),
    name,
    amount,
    category: 'Overig',
    frequency: 'Maand',
    active: true,
    profiles: [],
    overrides: {},
    start: '',
    end: '',
    kind: 'Vast',
    business: false,
    stay: '',
    state: '',
  };
}
export function initial(
  legacy?: Legacy[],
  year = new Date().getFullYear() + 1,
) {
  const profiles: Profile[] = [
    {
      id: 'lease',
      name: 'Werken in Nederland · leasebus',
      work: true,
      state: 'Lease',
      stay: 'Overig',
    },
    {
      id: 'owned',
      name: 'Werken in Nederland · eigen bus',
      work: true,
      state: 'Zakelijk',
      stay: 'Bus',
    },
    {
      id: 'europe',
      name: 'Europa · eigen bus',
      work: false,
      state: 'Op reis',
      stay: 'Bus',
    },
    {
      id: 'flat',
      name: 'Europa · appartement',
      work: false,
      state: 'Geen',
      stay: 'Appartement',
    },
    {
      id: 'world',
      name: 'Buiten Europa',
      work: false,
      state: 'Geschorst',
      stay: 'Overig',
    },
    {
      id: 'emergency',
      name: 'Noodbudget Nederland',
      work: false,
      state: 'Privé',
      stay: 'Bus',
    },
  ];
  const costs: Expense[] =
    legacy === undefined
      ? [
          newExpense('Mobiel', 30),
          newExpense('Vestigingsadres', 50),
          newExpense('Eten', 450),
          newExpense('Appartement', 1000),
        ]
      : legacy.map((row) => ({
          ...newExpense(row.name, row.amountCents / 100),
          id: row.id,
          profiles:
            row.scope === 'Met bus'
              ? ['owned', 'europe', 'emergency', 'lease']
              : row.scope === 'Zonder bus'
                ? ['flat', 'world']
                : [],
        }));
  for (const e of costs)
    if (/^(app?art[ae]ment|apartment)$/i.test(e.name)) {
      if (!legacy?.find((row) => row.id === e.id)?.scope)
        e.stay = 'Appartement';
      e.category = 'Verblijf';
    }
  for (const [name, amount, ids, business] of [
    ['Camping, parkeren en tol', 150, ['europe'], false],
    ['Vervoer', 0, ['flat', 'world'], false],
    ['Vluchten', 100, ['world'], false],
    ['Verblijf ter plaatse', 400, ['world', 'lease'], false],
    ['Zakelijke kosten', 0, ['owned', 'lease'], true],
    ['Brandstof leasebus', 350, ['lease'], true],
    ['Gereedschapsopslag', 0, [], true],
    ['Abonnementen', 0, [], false],
  ] as const)
    if (!costs.some((e) => e.name.toLowerCase() === name.toLowerCase()))
      costs.push({
        ...newExpense(name, amount),
        profiles: [...ids],
        business,
        category:
          name === 'Brandstof leasebus'
            ? 'Lease-brandstof'
            : name.includes('Verblijf')
              ? 'Verblijf'
              : 'Overig',
      });
  const periods: Period[] = [];
  return {
    name: 'Mijn jaarplan',
    year,
    profiles,
    costs,
    periods,
    base: 'flat',
    workProfile: 'owned',
    comparison: { work: 3, europe: 3 },
    vehicle: { ...vehicleDefaults },
    money: { ...moneyDefaults },
    investment: { ...investmentDefaults },
    variants: structuredClone(variants),
    variant: 'Realistisch' as keyof typeof variants,
    model: 'Uurtarief',
    protect: true,
    buy: false,
    includePurchase: true,
  };
}
export const dayMs = 86400000;
export function bounds(year: number, m: number) {
  return new Date(Date.UTC(year, m + 1, 0)).getUTCDate();
}
export function overlap(
  a: { start: string; end: string },
  b: { start: string; end: string },
) {
  return a.start <= b.end && b.start <= a.end;
}
export function monthly(e: Expense) {
  return (
    e.amount *
    { Maand: 1, Week: 52 / 12, Kwartaal: 1 / 3, Jaar: 1 / 12 }[e.frequency]
  );
}
export function vehicle(s: Scenario, state: State) {
  const v = s.vehicle,
    active = ['Zakelijk', 'Privé', 'Op reis'].includes(state),
    stored = state === 'Geschorst';
  const km = active
    ? ((v.km / 12) *
        (state === 'Privé'
          ? v.privateDriving
          : state === 'Zakelijk'
            ? v.businessDriving
            : 100)) /
      100
    : 0;
  const cash = active
    ? v.tax +
      v.insurance +
      v.inspection / 12 +
      v.tyres / 12 +
      ((km * v.litres) / 100) * v.diesel +
      v.interest / 12 +
      (state === 'Op reis' ? v.internet : 0)
    : stored
      ? v.parking + v.storedInsurance + v.suspension / 12 + v.interest / 12
      : state === 'Lease'
        ? v.lease
        : 0;
  const reserve = active
    ? ((v.maintenance + v.repair) * s.variants[s.variant].maintenance) / 100
    : 0;
  const upfront = v.price + v.conversion;
  const depreciation =
    (v.overrideDepreciation ||
      Math.max(0, upfront - v.resale) / Math.max(1, v.years)) / 12;
  const economic =
    active || stored
      ? cash +
        reserve +
        depreciation +
        (((upfront + v.resale) / 2) * v.opportunity) / 1200
      : cash;
  return { cash, reserve, km, economic, upfront, depreciation };
}
function applies(e: Expense, p: Profile, profile: string, date: string) {
  return (
    e.active &&
    (!e.start || date >= e.start) &&
    (!e.end || date <= e.end) &&
    (!e.profiles.length || e.profiles.includes(profile)) &&
    (!e.state || e.state === p.state) &&
    (!e.stay || e.stay === p.stay)
  );
}
function matchedFuel(s: Scenario, rows: Expense[], profile: Profile) {
  return rows
    .filter((e) => applies(e, profile, profile.id, s.year + '-01-01'))
    .reduce((sum, e) => sum + (e.overrides[profile.id] ?? monthly(e)), 0);
}
export function lifestyle(
  s: Scenario,
  p: Profile,
  profile: string,
  date: string,
) {
  let business = 0,
    personal = 0,
    housing = 0,
    deductible = 0;
  const lines: { name: string; amount: number }[] = [];
  const seen = new Set<string>();
  for (const e of s.costs) {
    if (seen.has(e.id) || !applies(e, p, profile, date)) continue;
    seen.add(e.id);
    const value = e.overrides[profile] ?? monthly(e);
    lines.push({ name: e.name, amount: value });
    if (e.category === 'Verblijf') housing += value;
    else if (e.business) business += value;
    else personal += value;
    if (e.business) deductible += value;
  }
  const v = vehicle(s, p.state);
  business += p.work ? s.money.operating : 0;
  deductible +=
    (p.work ? s.money.operating : 0) +
    (['Zakelijk', 'Lease'].includes(p.state) ? v.cash : 0);
  personal += s.variants[s.variant].unexpected;
  if (v.cash) lines.push({ name: 'Voertuig · ' + p.state, amount: v.cash });
  if (v.reserve)
    lines.push({ name: 'Onderhoud en reparatiereserve', amount: v.reserve });
  if (p.work && s.money.operating)
    lines.push({ name: 'Extra bedrijfskosten', amount: s.money.operating });
  if (s.variants[s.variant].unexpected)
    lines.push({
      name: 'Onvoorzien',
      amount: s.variants[s.variant].unexpected,
    });
  return {
    business,
    personal,
    housing,
    lines,
    vehicle: v.cash,
    reserve: v.reserve,
    deductible,
    total: business + personal + housing + v.cash + v.reserve,
  };
}
export function dailyRate(s: Scenario) {
  const m = s.money;
  return (
    ((s.model === 'Uurtarief'
      ? m.rate * m.hours
      : s.model === 'Maandomzet'
        ? (m.monthly * 12) / (52 * Math.max(1, m.days))
        : m.daily) *
      s.variants[s.variant].income) /
    100
  );
}
export function invest(s: Scenario, years: number) {
  const i = s.investment;
  let balance = i.initial,
    distributions = 0;
  const net = (i.growth - i.fees) * 0.01,
    rate = Math.pow(Math.max(0, 1 + net), 1 / 12) - 1;
  for (let m = 1; m <= Math.round(years * 12); m++) {
    const gain = balance * rate,
      distribution = Math.min(
        balance + gain,
        i.fixedDistribution
          ? i.fixedDistribution / 12
          : (balance * i.yield) / 1200,
      );
    balance +=
      gain -
      distribution -
      (Math.max(0, gain - distribution) * i.tax) / 100 +
      i.monthly +
      (m % 12 === 0 ? i.annual : 0);
    distributions += distribution * (1 - i.tax / 100);
  }
  return {
    balance,
    real: balance / Math.pow(1 + i.inflation / 100, years),
    distributions,
    passive:
      Math.min(
        balance,
        i.fixedDistribution
          ? i.fixedDistribution / 12
          : (balance * i.yield) / 1200,
      ) *
      (1 - i.tax / 100),
  };
}
function totals() {
  return {
    income: 0,
    business: 0,
    personal: 0,
    housing: 0,
    vehicle: 0,
    reserve: 0,
    tax: 0,
    vat: 0,
    days: 0,
    travelSpend: 0,
    travel: 0,
    deductible: 0,
    lease: 0,
    owned: 0,
    stored: 0,
    km: 0,
    economic: 0,
    passive: 0,
    net: 0,
  };
}
type Totals = ReturnType<typeof totals>;
export function simulate(s: Scenario) {
  const m = s.money,
    base = s.profiles.find((p) => p.id === s.base) ?? s.profiles[0],
    total = totals(),
    byPeriod: Record<string, Totals> = {};
  const closing: Record<string, number> = {};
  const months = [];
  let capital =
    m.capital -
    m.debt +
    m.incoming -
    m.liability -
    (s.buy ? s.vehicle.price + s.vehicle.conversion : 0) -
    s.investment.initial;
  let leaseStart = '',
    leaseFraction = 0,
    profit = 0,
    assignedTax = 0;
  for (let month = 0; month < 12; month++) {
    const row = totals(),
      length = bounds(s.year, month);
    const distribution =
      invest(s, (month + 1) / 12).distributions -
      invest(s, month / 12).distributions;
    for (let d = 1; d <= length; d++) {
      const dt = new Date(Date.UTC(s.year, month, d)),
        date = dt.toISOString().slice(0, 10);
      const period = s.periods.find((p) => date >= p.start && date <= p.end),
        p = period ?? base,
        id = period?.profile ?? base.id;
      const costs = lifestyle(s, p, id, date),
        v = vehicle(s, p.state),
        day = totals();
      const worked = p.work && (dt.getUTCDay() + 6) % 7 < m.days;
      day.days = Number(worked);
      day.travel = Number(!p.work && id !== 'emergency');
      day.income = worked ? dailyRate(s) : 0;
      for (const k of [
        'business',
        'personal',
        'housing',
        'vehicle',
        'reserve',
        'deductible',
      ] as const)
        day[k] = costs[k] / length;
      // Eén minimale looptijd per aaneengesloten leaseperiode.
      if (p.state === 'Lease') {
        if (!leaseStart) {
          capital -= s.vehicle.deposit;
          leaseStart = date;
          leaseFraction = 0;
        }
        leaseFraction += 1 / length;
        day.lease = 1 / length;
      }
      const next = new Date(dt.getTime() + dayMs).toISOString().slice(0, 10);
      if (
        leaseStart &&
        ((d === 31 && month === 11) ||
          (s.periods.find((q) => next >= q.start && next <= q.end) ?? base)
            .state !== 'Lease')
      ) {
        const first = new Date(leaseStart);
        const monthDelta =
          (dt.getUTCFullYear() - first.getUTCFullYear()) * 12 +
          dt.getUTCMonth() -
          first.getUTCMonth();
        const anniversary = Date.UTC(
          dt.getUTCFullYear(),
          dt.getUTCMonth(),
          Math.min(first.getUTCDate(), length),
        );
        const billedMonths = monthDelta + Number(dt.getTime() >= anniversary);
        const extra =
          (Math.max(s.vehicle.minimum, billedMonths) - leaseFraction) *
          s.vehicle.lease;
        capital += s.vehicle.deposit;
        day.vehicle += extra;
        day.deductible += extra;
        leaseStart = '';
      }
      day.owned =
        Number(['Zakelijk', 'Privé', 'Op reis'].includes(p.state)) / length;
      day.stored = Number(p.state === 'Geschorst') / length;
      day.km = v.km / length;
      day.economic = v.economic / length;
      profit += day.income - day.deductible;
      const tax = (Math.max(0, profit) * m.tax) / 100;
      day.tax = tax - assignedTax;
      assignedTax = tax;
      day.vat = (day.income * m.vat) / 100;
      day.passive = (m.passive + distribution) / length;
      day.travelSpend = day.travel
        ? day.business + day.personal + day.housing + day.vehicle + day.reserve
        : 0;
      day.net =
        day.income +
        day.passive -
        day.business -
        day.personal -
        day.housing -
        day.vehicle -
        day.reserve -
        day.tax;
      capital +=
        day.net -
        (d === length
          ? s.investment.monthly + (month === 11 ? s.investment.annual : 0)
          : 0);
      if (period) closing[period.id] = capital;
      const periodTotal = (byPeriod[period?.id ?? 'base'] ??= totals());
      for (const k of Object.keys(day) as (keyof Totals)[]) {
        row[k] += day[k];
        total[k] += day[k];
        periodTotal[k] += day[k];
      }
    }

    months.push({ ...row, capital });
  }
  return { total, months, byPeriod, capital, closing };
}
export function compareVan(
  s: Scenario,
  work: number,
  europe: number,
  abroad: number,
) {
  const v = s.vehicle,
    a = vehicle(s, 'Zakelijk'),
    t = vehicle(s, 'Op reis'),
    b = vehicle(s, 'Geschorst');
  const active = work + europe,
    lease =
      work > 0 ? Math.max(v.minimum, Math.ceil(work - 1e-8)) * v.lease : 0,
    housing = active * v.housingSaving;
  const cash = work * a.cash + europe * t.cash + abroad * b.cash,
    reserves = work * a.reserve + europe * t.reserve;
  const economic =
    work * a.economic + europe * t.economic + abroad * b.economic;
  const leaseProfile = s.profiles.find((p) => p.id === 'lease')!;
  const fuelRows = s.costs.filter((e) => e.category === 'Lease-brandstof');
  const avoidedFuel = work * matchedFuel(s, fuelRows, leaseProfile);
  const saving = lease + avoidedFuel + housing - cash - reserves;
  return {
    lease,
    housing,
    cash,
    reserves,
    economic,
    saving,
    avoidedFuel,
    net: lease + avoidedFuel + housing - economic,
    deposit: work > 0 ? v.deposit : 0,
    payback: saving > 0 ? a.upfront / saving : Infinity,
    five: saving * 5 - (s.includePurchase ? a.upfront : 0),
  };
}
export function runway(capital: number, burn: number) {
  return burn > 0 ? Math.max(0, capital) / burn : Infinity;
}

export function planningMetrics(s: Scenario) {
  const m = s.money,
    date = s.year + '-01-01',
    base = s.profiles.find((p) => p.id === s.base)!,
    work =
      s.profiles.find((p) => p.id === s.workProfile) ??
      s.profiles.find((p) => p.work) ??
      base;
  const rest = lifestyle(s, { ...base, work: false }, base.id, date),
    working = lifestyle(s, { ...work, work: true }, work.id, date);
  const vehicleValue = vehicle(s, 'Privé').upfront,
    upfront = s.buy ? vehicleValue : 0;
  const opening = m.capital + m.incoming - m.debt - m.liability,
    cash = opening - upfront - s.investment.initial,
    available = cash - (s.protect ? m.emergency : 0);
  const passive = m.passive + invest(s, 0).passive,
    burn = rest.total - passive,
    capacity = 52 * m.days,
    increment = capacity ? ((working.total - rest.total) * 12) / capacity : 0;
  const taxablePerDay = capacity
    ? dailyRate(s) - ((working.deductible - rest.deductible) * 12) / capacity
    : 0;
  function workNet(days: number) {
    return (
      days * (dailyRate(s) - increment) -
      (Math.max(0, days * taxablePerDay - rest.deductible * 12) * m.tax) / 100
    );
  }
  let required = 0;
  while (required <= capacity && workNet(required) < burn * 12) required++;
  if (required > capacity) required = Infinity;
  const perWorkDay = capacity
    ? dailyRate(s) -
      (working.total * 12) / capacity -
      (Math.max(0, dailyRate(s) - (working.deductible * 12) / capacity) *
        m.tax) /
        100 +
      (passive * 12) / capacity
    : 0;
  const goalDays =
    m.goal <= available
      ? 0
      : perWorkDay > 0
        ? Math.ceil((m.goal - available) / perWorkDay)
        : Infinity;
  const chosenDays = m.days * m.weeks,
    chosenProfit =
      chosenDays * dailyRate(s) - (working.deductible * m.weeks * 12) / 52;
  return {
    base,
    rest,
    passive,
    burn,
    opening,
    upfront,
    available,
    required,
    goalDays,
    capacity,
    life: runway(available, burn),
    chosenProfit,
    chosenNet: chosenProfit - (Math.max(0, chosenProfit) * m.tax) / 100,
  };
}
export function projectedWorth(
  s: Scenario,
  r: ReturnType<typeof simulate>,
  years: number,
) {
  const i = s.investment,
    v = s.vehicle,
    portfolio = invest(s, years),
    first = invest(s, 1);
  const held = s.buy || r.total.owned + r.total.stored > 0;
  const car = held
    ? Math.max(
        Math.min(v.resale, v.price + v.conversion),
        v.price + v.conversion - vehicle(s, 'Privé').depreciation * 12 * years,
      )
    : 0;
  const recurring =
    r.total.net - first.distributions - i.monthly * 12 - i.annual;
  return (
    planningMetrics(s).opening -
    (s.buy ? v.price + v.conversion : 0) -
    i.initial +
    recurring * years +
    portfolio.balance +
    portfolio.distributions +
    car
  );
}
export const templates = [
  'Leeg jaarplan',
  'Eigen bus · zes maanden werken',
  'Leasebus · drie maanden werken',
  'Eigen bus · negen maanden stalling',
  'Wereldreis zonder bus',
  'Europa in appartementen',
  'Twee jaar vermogensopbouw',
];
export function fromTemplate(
  index: number,
  legacy: Legacy[] | undefined,
  year: number,
) {
  const s = initial(legacy, year);
  if (!index) return s;
  s.name = templates[index];
  s.buy = [1, 3].includes(index);
  s.base = ['flat', 'europe', 'flat', 'world', 'world', 'flat', 'owned'][index];
  if (index === 4) {
    const world = s.profiles.find((p) => p.id === 'world')!;
    world.state = 'Geen';
  }
  const months =
    index === 1 ? 6 : index === 2 || index === 3 ? 3 : index === 6 ? 12 : 0;
  if (months) {
    const p = s.profiles.find(
      (p) => p.id === (index === 2 ? 'lease' : 'owned'),
    )!;
    s.periods.push({
      ...p,
      id: crypto.randomUUID(),
      profile: p.id,
      start: year + '-01-01',
      end: new Date(Date.UTC(year, months, 0)).toISOString().slice(0, 10),
    });
  }
  s.comparison = {
    work: months,
    europe: index === 1 ? 6 : index === 5 ? 12 : 0,
  };
  if (index === 6) s.investment.years = 2;
  return s;
}
