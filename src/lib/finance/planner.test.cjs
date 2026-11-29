require('ts-node').register({
  transpileOnly: true,
  compilerOptions: { module: 'commonjs', moduleResolution: 'node' },
});
const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
  initial,
  fromTemplate,
  simulate,
  vehicle,
  monthly,
  compareVan,
  overlap,
  invest,
  lifestyle,
  runway,
  planningMetrics,
  projectedWorth,
} = require('./planner.ts');
const { scenarioSchema } = require('./schema.ts');
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} ≠ ${b}`);
const blank = () => {
  const s = initial([], 2028);
  s.costs = [];
  return s;
};
function period(s, id, start, end) {
  const p = s.profiles.find((p) => p.id === id);
  return { ...p, profile: id, id: crypto.randomUUID(), start, end };
}
test('bestaande bedragen, appartement en gedeelde kosten', () => {
  const s = initial(
    [
      { id: 'food', name: 'Eten', amountCents: 45000 },
      { id: 'apt', name: 'Apartament', amountCents: 100000 },
    ],
    2028,
  );
  const flat = s.profiles.find((p) => p.id === 'flat'),
    van = s.profiles.find((p) => p.id === 'europe');
  near(lifestyle(s, flat, flat.id, '2028-02-01').total, 1450);
  near(lifestyle(s, van, van.id, '2028-02-01').housing, 0);
  s.costs.push({ ...s.costs[0], profiles: ['flat'] });
  near(lifestyle(s, flat, 'flat', '2028-02-01').total, 1450);
  assert.equal(scenarioSchema.safeParse(s).success, false);
});
test('week-, kwartaal- en jaarbedragen', () => {
  for (const [frequency, amount, expected] of [
    ['Week', 12, 52],
    ['Kwartaal', 30, 10],
    ['Jaar', 1200, 100],
  ])
    near(monthly({ frequency, amount }), expected);
});
test('deelmaand, schrikkeljaar en inclusieve grenzen', () => {
  const s = blank();
  const e = initial().costs[0];
  s.costs = [{ ...e, amount: 290, start: '2028-02-10', end: '2028-02-19' }];
  const r = simulate(s);
  near(r.total.personal, 100);
  near(r.months[1].capital, -100);
  s.costs[0].active = false;
  near(simulate(s).total.personal, 0);
});
test('overlap geblokkeerd en nooit twee keer omzet op dezelfde dag', () => {
  const s = blank();
  const one = period(s, 'owned', '2028-01-03', '2028-01-09');
  s.periods = [one];
  const amount = simulate(s).total.income;
  s.periods.push({ ...one, id: 'two' });
  assert.ok(overlap(one, s.periods[1]));
  assert.equal(scenarioSchema.safeParse(s).success, false);
  near(simulate(s).total.income, amount);
  near(amount, 3600);
});
test('schorsing schakelt diesel, wegenbelasting, Starlink en actieve verzekering uit', () => {
  const s = blank();
  s.vehicle.suspension = 120;
  const v = vehicle(s, 'Geschorst');
  near(v.cash, 125);
  near(v.reserve, 0);
  near(v.km, 0);
  near(vehicle(s, 'Op reis').cash, 650);
});
test('zes weken lease met drie maanden minimum en terugbetaalbare borg', () => {
  const s = blank();
  s.vehicle.deposit = 5000;
  s.periods = [period(s, 'lease', '2028-01-01', '2028-02-11')];
  near(simulate(s).total.vehicle, 4500);
  const c = compareVan(s, 1.4, 0, 10.6);
  near(c.lease, 4500);
  near(c.deposit, 5000);
  s.vehicle.deposit = 0;
  near(compareVan(s, 1.4, 0, 10.6).net, c.net);
});
test('afschrijving en aankoop afzonderlijk, aankoopvergelijking verandert jaarplan niet', () => {
  const s = blank();
  s.buy = true;
  s.money.capital = 50000;
  near(vehicle(s, 'Privé').depreciation * 12, 2000);
  near(simulate(s).capital, 30000);
  const c = compareVan(s, 6, 3, 3);
  s.includePurchase = false;
  near(compareVan(s, 6, 3, 3).five - c.five, 20000);
  near(simulate(s).capital, 30000);
});
test('btw is geen inkomen, verlies vermindert de jaarbelasting', () => {
  const s = blank();
  s.base = 'lease';
  s.money.days = 5;
  s.money.operating = 12000;
  s.vehicle.lease = 0;
  const t = simulate(s).total;
  near(t.tax, Math.max(0, t.income - 144000) * 0.3);
  near(t.vat, t.income * 0.21);
  near(t.net, t.income - 144000 - t.tax);
});
test('beleggingsgroei en uitgekeerd geld apart in kas en vermogen', () => {
  const s = blank();
  s.money.capital = 20000;
  s.investment.initial = 10000;
  s.investment.growth = 0;
  near(projectedWorth(s, simulate(s), 5), 20000);
  s.investment.yield = 4;
  const i = invest(s, 1),
    r = simulate(s);
  near(i.balance + i.distributions, 10000);
  near(r.capital, 10000 + i.distributions);
  near(projectedWorth(s, r, 3), 20000);
});
test('noodreserve en passief inkomen bepalen besteedbare looptijd', () => {
  const s = initial(undefined, 2028);
  s.money.capital = 16300;
  s.money.emergency = 1000;
  near(planningMetrics(s).life, 10);
  s.protect = false;
  near(planningMetrics(s).available, 16300);
  assert.equal(runway(3000, 0), Infinity);
});
test('alle voorbeeldscenario’s voldoen aan het opslagschema', () => {
  for (let i = 0; i < 7; i++)
    assert.ok(
      scenarioSchema.safeParse(fromTemplate(i, undefined, 2028)).success,
    );
});
test('één contractmaand over een maandgrens en borg terug bij einde', () => {
  const s = blank();
  s.vehicle.minimum = 1;
  s.vehicle.deposit = 500;
  s.periods = [period(s, 'lease', '2028-01-15', '2028-02-14')];
  const r = simulate(s);
  near(r.total.vehicle, 1500);
  near(r.months[0].capital, r.months[0].net - 500);
  near(r.capital, r.total.net);
});
test('profielbedrag vervangt de gedeelde kostenpost één keer', () => {
  const s = initial(undefined, 2028),
    food = s.costs.find((e) => e.name === 'Eten');
  food.overrides = { flat: 200 };
  const p = s.profiles.find((p) => p.id === 'flat');
  let c = lifestyle(s, p, 'flat', '2028-01-01');
  near(c.total, 1280);
  near(
    c.lines.reduce((sum, line) => sum + line.amount, 0),
    c.total,
  );
  food.overrides.flat = 0;
  near(lifestyle(s, p, 'flat', '2028-01-01').total, 1080);
});
