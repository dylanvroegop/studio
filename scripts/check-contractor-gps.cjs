// Alleen GET naar de ingestelde tracker. Geen database, adressen, tokens of GPS-coördinaten in uitvoer.
require('ts-node').register({ transpileOnly: true, compilerOptions: { module: 'commonjs', moduleResolution: 'node' } });
const { trackerDevice, traccarList, GpsSyncError } = require('../src/lib/traccar-client-server.ts');
const { amsterdamDayRange, todayAmsterdam, addDays } = require('../src/lib/contractor.ts');

async function check() {
  const dates = process.argv.length > 2 ? process.argv.slice(2) : [addDays(todayAmsterdam(), -1), todayAmsterdam()];
  if (dates.length > 7 || dates.some(date => !/^\d{4}-\d{2}-\d{2}$/.test(date) || addDays(date, 0) !== date)) {
    throw new GpsSyncError('date', 'Geef maximaal zeven datums op als JJJJ-MM-DD.');
  }
  const device = await trackerDevice();
  for (const date of new Set(dates)) {
    const range = amsterdamDayRange(date);
    const query = new URLSearchParams({ deviceId: String(device.id), ...range });
    const rows = await traccarList('/api/positions?' + query);
    const times = rows.filter(p => p.valid !== false && Number.isFinite(p.latitude) && Number.isFinite(p.longitude)
      && (p.accuracy == null || (p.accuracy >= 0 && p.accuracy <= 150)))
      .map(p => Date.parse(p.fixTime || p.deviceTime || ''))
      .filter(ms => ms >= Date.parse(range.from) && ms < Date.parse(range.to) && ms <= Date.now()).sort((a,b) => a-b);
    console.log(date, { ontvangen: rows.length, bruikbaar: times.length,
      gatenBoven20Minuten: times.filter((ms,i) => i && ms-times[i-1] > 1200000).length });
    if (!times.length) process.exitCode = 2;
  }
}
check().catch(error => {
  console.error(error instanceof GpsSyncError ? error.reason + ' · ' + error.message : 'Controle mislukt.');
  process.exitCode = 1;
});
