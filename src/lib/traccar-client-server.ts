// Alleen vaste foutteksten teruggeven. Een serverantwoord kan locatiegegevens bevatten.
export class GpsSyncError extends Error {
  constructor(public readonly reason: string, message: string) { super(message); }
}

export async function traccarList<T>(path: string): Promise<T[]> {
  const token = process.env.TRACCAR_API_TOKEN?.trim();
  const server = process.env.TRACCAR_SERVER_URL?.trim().replace(/\/+$/, '').replace(/\/api$/, '');
  if (!token || !server) throw new GpsSyncError('tracker_config', 'Controleer de Traccar-server en het API-token.');
  for (let attempt = 0; ; attempt++) {
    const response = await fetch(server + path, {
      headers: { Authorization: 'Bearer ' + token, Accept: 'application/json' },
      cache: 'no-store', signal: AbortSignal.timeout(8000),
    }).catch(() => null);
    if (!attempt && response && [502, 503, 504].includes(response.status)) {
      await new Promise(resolve => setTimeout(resolve, 300));
      continue;
    }
    if (!response) throw new GpsSyncError('tracker_network', 'Geen verbinding met de Traccar-server.');
    if (!response.ok) {
      const reason = [401,403].includes(response.status) ? 'Controleer het API-token en de apparaatmachtigingen.' :
        response.status === 429 ? 'Te veel GPS-verzoeken. Probeer het later opnieuw.' : 'Controleer het Traccar-serveradres.';
      throw new GpsSyncError('tracker_http_' + response.status, 'Traccar HTTP ' + response.status + '. ' + reason);
    }
    const rows = await response.json().catch(() => null);
    if (!Array.isArray(rows)) throw new GpsSyncError('tracker_response', 'Traccar gaf geen geldige lijst terug. Controleer het serveradres.');
    return rows;
  }
}

export async function trackerDevice() {
  const identifier = process.env.TRACCAR_DEVICE_IDENTIFIER?.trim();
  if (!identifier) throw new GpsSyncError('tracker_config', 'GPS-apparaat is niet ingesteld.');
  const devices = await traccarList<{id:number;uniqueId:string;positionId?:number}>('/api/devices?uniqueId=' + encodeURIComponent(identifier));
  const device = devices.find(d => d.uniqueId === identifier);
  if (!device?.id) throw new GpsSyncError('tracker_device', 'GPS-apparaat niet gevonden. Controleer de apparaatcode en toegang.');
  return device;
}
