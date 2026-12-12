import assert from 'node:assert/strict';
import { addDays, contractorStateSchema, emptyContractor, emptyDay, type SideJob, type WeekInvoice } from '../lib/contractor';
import { defaultProjection, monthlyCosts, projectContractor, projectionBasis, projectionDates } from '../lib/contractor-projection';

const today = '2026-12-12';
const dates = projectionDates(today);
assert.deepEqual(dates, ['2027-01-01', '2027-02-01', '2027-03-01', '2027-06-12']);
assert.equal(projectionDates('2027-08-31')[3], '2028-02-29');

const workWeek = (monday: string, lastDay: number) => [10, 10, 10, 10, lastDay].map((hours, i) =>
  ({ ...emptyDay(addDays(monday, i)), hours, kmOut: 100 }));
const state = emptyContractor();
state.days = workWeek('2026-12-07', 8);
const settings = defaultProjection();
const basis = projectionBasis(state, {}, today, settings);
assert.equal(basis.count, 1);
assert.equal(basis.hours, 48);
assert.equal(basis.income, 3080);
assert.equal(basis.usingGoal, false);

// De factuur bevat materiaal en btw. Het tarief van deze week was anders.
const invoice: WeekInvoice = {
  id: 'a', number: '1', hours: 48, km: 500, materials: 300, subtotal: 3140, vat: 659.4, total: 3799.4,
};
const invoices = { '2026-12-07': invoice };
state.days.push(...workWeek('2026-12-14', 12));
const partial = projectionBasis(state, invoices, '2026-12-16', settings);
assert.equal(partial.hours, 48);
assert.equal(partial.income, 2840);
assert.equal(partial.weeks[0].hours, 30);
assert.equal(partial.weeks[0].included, false);
const average = projectionBasis(state, invoices, '2026-12-19', settings);
assert.equal(average.count, 2);
assert.equal(average.hours, 50);
assert.equal(average.income, (2840 + 3320) / 2);
assert.equal(projectionBasis(state, invoices, '2026-12-19', { ...settings, weeks: { '2026-12-07': 'exclude' } }).hours, 52);
assert.equal(projectionBasis(state, {}, '2026-12-08', settings).usingGoal, true);
assert.equal(projectionBasis(state, {}, '2026-12-08', { ...settings, weeks: { '2026-12-07': 'include' } }).hours, 20);
assert.equal(projectionBasis(state, invoices, today, { ...settings, useGoal: true }).income, 3200);
assert.equal(projectionBasis(emptyContractor(), { '2026-12-07': { ...invoice, hours: 0 } }, today, settings).count, 0);

// Het peilmoment is na de afschrijving en vóór de werkdag van de eerste.
const [jan, feb, mar, june] = projectContractor(today, dates, basis, settings);
assert.equal(monthlyCosts(settings), 2778);
assert.deepEqual(jan.base, {
  workdays: 14, hours: 134.4, contractor: 8624, jobs: 0, jobCount: 0, months: 1, fixed: 2778,
  nights: 15, hotel: 975, trips: 2, germany: 228, balance: 4643,
});
assert.deepEqual(jan.combined, jan.base);
assert.equal(feb.base.workdays - jan.base.workdays, 21);
assert.equal(mar.base.workdays - feb.base.workdays, 20);
assert.equal(june.base.months, 6);
assert.equal(projectContractor('2027-01-01', ['2027-01-02'], basis, settings)[0].base.fixed, 0);
const before = projectContractor(today, ['2027-01-01', '2026-12-31', '2027-01-01'], basis, settings);
assert.equal(before.length, 2);
assert.equal(before[0].base.fixed, 0);
assert.equal(before[0].base.workdays, 13);
assert.equal(projectContractor(today, dates, basis, { ...settings, daysOff: ['2026-12-25'] })[0].base.workdays, 13);

const weekend: SideJob = {
  id: '10000000-0000-4000-8000-000000000001', name: 'Test', start: '2026-12-19',
  days: 2, amount: 1700, repeatWeeks: 0, enabled: true,
};
function withJob(patch: Partial<SideJob>, targets = dates) {
  return projectContractor(today, targets, basis, { ...settings, jobs: [{ ...weekend, ...patch }] });
}
const [sun, mon, nextYear] = withJob({}, ['2026-12-20', '2026-12-21', dates[0]]);
assert.equal(sun.combined.jobs, 0);
assert.equal(mon.combined.jobs, 1700);
assert.deepEqual(nextYear.base, jan.base);
assert.equal(nextYear.combined.balance - jan.base.balance, 1814);
assert.equal(nextYear.combined.trips, 1);
assert.deepEqual(withJob({ enabled: false })[0].combined, jan.base);
assert.equal(withJob({ start: '2026-12-14' })[0].combined.workdays, 12);
assert.equal(withJob({ repeatWeeks: 1 })[0].combined.jobs, 3400);
assert.equal(withJob({ repeatWeeks: 1 })[0].combined.germany, 0);
assert.equal(withJob({ repeatWeeks: 2 })[0].combined.jobs, 1700);
assert.equal(withJob({ repeatWeeks: 2, start: '2026-11-21' })[0].combined.jobs, 1700);
assert.equal(withJob({ start: '2026-12-05' })[0].combined.jobs, 0);

const saved = { ...state, projection: { ...settings, jobs: [weekend], target: '2027-01-15' } };
assert.deepEqual(contractorStateSchema.parse(saved), saved);
for (const patch of [{ days: 0 }, { start: '2027-02-29' }, { amount: -1 }, { repeatWeeks: -1 }]) {
  const projection = { ...settings, jobs: [{ ...weekend, ...patch }] };
  assert.equal(contractorStateSchema.safeParse({ ...state, projection }).success, false);
}
console.log('Aannemersprojectie, weekgemiddelden, maandgrenzen en eigen klussen geslaagd.');
