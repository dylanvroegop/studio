import assert from 'node:assert/strict';
import { contractorLocationHours } from '../lib/contractor-location-hours';
import './run-contractor-projection-tests';
import { addDays, amsterdamDayRange, emptyDay, emptyContractor, estimateContractorGps, hoursFromTimes, mondayOf, weekTotals, distributeProjectHours, projectHoursTotal, projectHoursIssue, contractorDaySchema, contractorStateSchema, materialLineTotal } from '../lib/contractor';

assert.equal(mondayOf('2026-12-13'), '2026-12-07');
assert.equal(addDays('2026-12-28', 6), '2027-01-03');
assert.equal(hoursFromTimes('08:00', '18:00', 30), 9.5);
assert.equal(hoursFromTimes('18:00', '08:00', 0), 0);
const days = [{ ...emptyDay('2026-12-07'), hours: 10, kmOut: 60, kmBack: 60, kmDay: 10 }];
const totals = weekTotals(days, emptyContractor().profile);
assert.deepEqual(totals, { hours: 10, km: 130, labor: 600, travel: 52, materials: 0, subtotal: 652, vat: 0, total: 652 });
assert.equal(weekTotals(days, { ...emptyContractor().profile, vatMode: '21' }).total, 788.92);
const summer = amsterdamDayRange('2026-03-29');
assert.equal((Date.parse(summer.to) - Date.parse(summer.from)) / 3600000, 23);
const point = (time: string, lat: number, speed_kmh = 0) => ({ latitude: lat, longitude: 5, speed_kmh, recorded_at: '2026-12-07T' + time + ':00Z' });
const suggestion = estimateContractorGps([
  point('06:00', 52.0), point('06:10', 52.0), point('06:20', 52.1, 60),
  point('07:00', 52.2), point('07:10', 52.2), point('07:30', 52.2),
  point('08:00', 52.2), point('08:20', 52.2), point('08:40', 52.2),
  point('09:00', 52.2), point('09:20', 52.2), point('09:40', 52.2),
  point('10:00', 52.2), point('10:20', 52.2), point('10:40', 52.2),
  point('11:00', 52.2), point('11:20', 52.2), point('11:40', 52.2),
  point('12:00', 52.3, 60), point('12:10', 52.4), point('12:20', 52.4),
  point('12:40', 52.4), point('13:00', 52.4), point('13:20', 52.4),
  point('13:40', 52.4), point('14:00', 52.4), point('14:20', 52.4),
  point('14:40', 52.4), point('15:00', 52.4), point('15:20', 52.4),
  point('15:40', 52.4), point('16:00', 52.4), point('16:20', 52.3, 60),
  point('16:40', 52.0), point('17:00', 52.0),
], [
  { id: 'a', name: 'A', address: 'A', coords: { lat: 52.2, lng: 5 }, active: true },
  { id: 'b', name: 'B', address: 'B', coords: { lat: 52.4, lng: 5 }, active: true },
], { lat: 52, lng: 5 });
assert.ok(suggestion);
assert.equal(suggestion.start, '08:00');
assert.equal(suggestion.end, '17:00');
assert.equal(suggestion.hours, 9);
assert.deepEqual(suggestion.projectIds, ['a', 'b']);
assert.deepEqual(suggestion.projectHours, { a: 5.17, b: 3.83 });
assert.deepEqual(distributeProjectHours(suggestion.projectIds, suggestion.projectHours, 8.5), { a: 4.88, b: 3.62 });
assert.equal(projectHoursTotal(distributeProjectHours(['a', 'b', 'c'], { a: 1, b: 1, c: 1 }, 10)), 10);
assert.deepEqual(distributeProjectHours(['a', 'b'], { a: 2, b: 1 }, 0), { a: 0, b: 0 });
assert.equal(estimateContractorGps([], [], null), null);
// Existing days stay valid, and stored project allocations never change day billing.
const a = '10000000-0000-4000-8000-000000000001', b = '10000000-0000-4000-8000-000000000002';
const legacy = { ...emptyDay('2026-12-07'), projectIds: [a, b], hours: 10 };
assert.equal(contractorDaySchema.safeParse(legacy).success, true);
const split = { ...legacy, projectHours: { [a]: 7.5, [b]: 2.5 } };
const locationDetails = { [a]: {name: 'Verbouwing', address: 'Adres A'}, [b]: {name: 'Verbouwing', address: 'Adres B'} };
assert.deepEqual(contractorLocationHours(split, locationDetails).map(r => [r.address, r.hours]), [['Adres A', 7.5], ['Adres B', 2.5]]);
assert.deepEqual(contractorLocationHours(legacy, locationDetails).map(r => r.hours), [null, null]);
assert.deepEqual(contractorLocationHours({...split, hours: 9}, locationDetails).map(r => r.hours), [null, null]);
assert.equal(contractorLocationHours({...legacy, projectIds: [a]}, undefined)[0].hours, 10);
assert.equal(contractorLocationHours({...legacy, projectIds: [a]}, undefined)[0].address, 'Adres niet vastgelegd');
assert.equal(contractorDaySchema.safeParse(split).success, true);
assert.equal(projectHoursIssue(split), null);
assert.equal(weekTotals([legacy], emptyContractor().profile).labor, weekTotals([split], emptyContractor().profile).labor);
assert.equal(contractorDaySchema.safeParse({ ...split, projectHours: { [a]: 7.5 } }).success, false);
assert.equal(contractorDaySchema.safeParse({ ...split, hours: 9 }).success, false);
assert.equal(contractorDaySchema.safeParse({ ...split, projectIds: [a] }).success, false);
assert.equal(contractorDaySchema.safeParse({ ...legacy, projectHours: { [a]: 10, [b]: 0 } }).success, true);
const revisit = estimateContractorGps([
  point('07:00', 52.2), point('07:30', 52.2),
  point('08:00', 52.4), point('08:30', 52.4),
  point('09:00', 52.2), point('09:30', 52.2),
], [
  { id: 'a', name: 'A', address: 'A', coords: { lat: 52.2, lng: 5 }, active: true },
  { id: 'b', name: 'B', address: 'B', coords: { lat: 52.4, lng: 5 }, active: true },
], null);
assert.ok(revisit);
assert.deepEqual(revisit.projectHours, { a: 1.5, b: 1 });
const material = { id: '10000000-0000-4000-8000-000000000003', projectId: a, name: 'Multiplex 18 mm', description: 'Aftimmering badkamer', supplier: 'Bouwmaat', unit: 'stuk', quantity: 2, priceExcl: 30, charge: true };
const freeMaterial = { ...material, id: '10000000-0000-4000-8000-000000000004', charge: false };
const materialDay = { ...split, materials: [material, freeMaterial] };
assert.equal(contractorDaySchema.safeParse(materialDay).success, true);
assert.equal(materialLineTotal(material), 60);
assert.equal(materialLineTotal(freeMaterial), 0);
assert.equal(weekTotals([materialDay], emptyContractor().profile).total, 660);
assert.equal(weekTotals([materialDay], { ...emptyContractor().profile, vatMode: '21' }).total, 798.6);
assert.equal(contractorDaySchema.safeParse({ ...materialDay, materials: [{ ...material, priceExcl: null }] }).success, false);
assert.equal(contractorDaySchema.safeParse({ ...materialDay, materials: [{ ...freeMaterial, priceExcl: null, quantity: null }] }).success, true);
assert.equal(contractorDaySchema.safeParse({ ...materialDay, materials: [material, material] }).success, false);
const state = { ...emptyContractor(), projects: [
  { id: a, name: 'A', address: 'A', coords: null, active: true },
  { id: b, name: 'B', address: 'B', coords: null, active: true },
], days: [materialDay] };
assert.equal(contractorStateSchema.safeParse(state).success, true);
assert.equal(contractorStateSchema.safeParse({ ...state, days: [{ ...materialDay, materials: [{ ...material, projectId: material.id }] }] }).success, false);
console.log('Contractor calculation, GPS and material tests passed.');

// Boodschappen zijn projectgebonden en wijzigen nooit gebruikte materialen of factuurbedragen.
const shopping = { id: material.id, projectId: a, text: 'Buitendeur 2015 × 830', done: false, date: '2026-12-20' };
const withShopping = contractorStateSchema.parse({ ...state, shopping: [shopping], projects: state.projects.map(p => ({ ...p, description: 'Afbouw' })) });
assert.equal(withShopping.shopping?.[0].text, shopping.text);
assert.equal(withShopping.projects[0].description, 'Afbouw');
assert.deepEqual(weekTotals(withShopping.days, withShopping.profile), weekTotals(state.days, state.profile));
assert.equal(contractorStateSchema.safeParse({ ...state, shopping: [{ ...shopping, projectId: material.id }] }).success, false);
assert.equal(contractorStateSchema.safeParse({ ...state, shopping: [shopping, shopping] }).success, false);
assert.equal(contractorStateSchema.safeParse({ ...state, shopping: [{ ...shopping, text: '   ' }] }).success, false);
assert.equal(contractorStateSchema.safeParse({ ...state, shopping: [{ ...shopping, done: true }], projects: state.projects.map(p => ({ ...p, active: false })) }).success, true);
console.log('Project shopping and legacy compatibility tests passed.');
