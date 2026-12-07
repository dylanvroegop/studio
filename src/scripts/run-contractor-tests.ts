import assert from 'node:assert/strict';
import { addDays, amsterdamDayRange, emptyDay, emptyContractor, estimateContractorGps, hoursFromTimes, mondayOf, weekTotals } from '../lib/contractor';

assert.equal(mondayOf('2026-12-13'), '2026-12-07');
assert.equal(addDays('2026-12-28', 6), '2027-01-03');
assert.equal(hoursFromTimes('08:00', '18:00', 30), 9.5);
assert.equal(hoursFromTimes('18:00', '08:00', 0), 0);
const days = [{ ...emptyDay('2026-12-07'), hours: 10, kmOut: 60, kmBack: 60, kmDay: 10 }];
const totals = weekTotals(days, emptyContractor().profile);
assert.deepEqual(totals, { hours: 10, km: 130, labor: 600, travel: 52, subtotal: 652, vat: 0, total: 652 });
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
assert.equal(estimateContractorGps([], [], null), null);
console.log('Contractor calculation and GPS tests passed.');
