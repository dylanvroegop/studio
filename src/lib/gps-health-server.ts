import { trackerDevice, traccarList } from './traccar-client-server';
import { gpsHealth, type GpsHealth } from '@/lib/gps-health';

interface Position { deviceId?: number; fixTime?: string; deviceTime?: string; valid?: boolean; speed?: number; attributes?: { motion?: boolean } }

export function recentGpsHealth(positions: Position[], deviceId: number, now = Date.now()): GpsHealth {
  // Een fout punt in de toekomst mag actuele, geldige punten niet overschaduwen.
  const latest = positions.filter(p => p.deviceId === deviceId && p.valid !== false)
    .map(position => ({ position, time: Date.parse(position.fixTime || position.deviceTime || '') }))
    .filter(({ time }) => Number.isFinite(time) && time <= now + 5 * 60_000)
    .sort((a, b) => b.time - a.time)[0];
  const health = gpsHealth(latest ? new Date(latest.time).toISOString() : null, now);
  // Expliciete stilstand kan de tracker laten slapen. Dit bewijst geen actuele
  // GPS-verbinding: na maximaal 24 uur zonder punt blijft controle nodig.
  if (latest && health.state === 'stale' && health.minutesWithoutFix! < 24 * 60
    && latest.position.attributes?.motion === false
    && (latest.position.speed === undefined || latest.position.speed === 0)) {
    return { ...health, state: 'stationary' };
  }
  return health;
}

export async function readGpsHealth(now = Date.now()): Promise<GpsHealth> {
  const device = await trackerDevice();
  const query = new URLSearchParams({ deviceId: String(device.id), from: new Date(now - 30 * 60_000).toISOString(), to: new Date(now).toISOString() });
  const positions: Position[] = await traccarList<Position>(`/api/positions?${query}`);
  // Ook na het venster van 30 minuten moet het laatste stilstandpunt bekend blijven.
  if (device.positionId && recentGpsHealth(positions, device.id, now).state !== 'ok') {
    const latest: Position[] = await traccarList<Position>(`/api/positions?id=${encodeURIComponent(device.positionId)}`);
    positions.push(...latest);
  }
  return recentGpsHealth(positions, device.id, now);
}
