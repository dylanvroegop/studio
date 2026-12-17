import { get as httpsGet } from 'node:https';
import { get as httpGet } from 'node:http';

// Alleen vaste foutteksten teruggeven. Een serverantwoord kan locatiegegevens bevatten.
export class GpsSyncError extends Error {
  constructor(public readonly reason: string, message: string) { super(message); }
}

const failures: Record<string, string> = {
  ENOTFOUND: 'Het serveradres van Traccar is niet gevonden.',
  EAI_AGAIN: 'De DNS-server kon het Traccar-adres tijdelijk niet vinden.',
  ECONNREFUSED: 'De Traccar-server weigert de verbinding. Controleer de service en de poort.',
  ECONNRESET: 'De Traccar-server verbrak de verbinding.',
  ENETUNREACH: 'Het netwerk van de Traccar-server is onbereikbaar.',
  EHOSTUNREACH: 'De Traccar-server is onbereikbaar.',
  ETIMEDOUT: 'De Traccar-server reageert niet op tijd.',
  CERT_HAS_EXPIRED: 'Het TLS-certificaat van Traccar is verlopen. Vernieuw het op de server.',
  ERR_TLS_CERT_ALTNAME_INVALID: 'Het TLS-certificaat hoort bij een andere servernaam.',
  UNABLE_TO_VERIFY_LEAF_SIGNATURE: 'De certificaatketen van Traccar is onvolledig.',
  UNABLE_TO_GET_ISSUER_CERT_LOCALLY: 'Het Traccar-certificaat heeft geen vertrouwde uitgever.',
  DEPTH_ZERO_SELF_SIGNED_CERT: 'Traccar gebruikt een niet-vertrouwd eigen certificaat.',
  ERR_SSL_WRONG_VERSION_NUMBER: 'Controleer het protocol en de poort van de Traccar-server.',
  ERR_INVALID_URL: 'Het Traccar-serveradres is ongeldig.',
  ERR_INVALID_CHAR: 'Controleer het formaat van het Traccar-token.',
};

function connectionError(error: unknown): GpsSyncError {
  const err = error as {name?: string; code?: string; cause?: {code?: string}};
  const code = err?.name === 'TimeoutError' || err?.name === 'AbortError' ? 'ETIMEDOUT' : err?.cause?.code || err?.code;
  if (code && Object.prototype.hasOwnProperty.call(failures, code)) {
    return new GpsSyncError('tracker_' + code.toLowerCase(), failures[code]);
  }
  return new GpsSyncError('tracker_network', 'Geen verbinding met de Traccar-server.');
}

// Nieuwe verbinding zonder hergebruik van een verbroken socket. Zelfde host,
// poort en certificaatcontrole. Geef de autorisatie nooit door aan redirects.
function ipv4Request(url: URL, headers: Record<string,string>): Promise<Response> {
  const get = url.protocol === 'https:' ? httpsGet : httpGet;
  return new Promise((resolve, reject) => {
    const req = get(url, {headers, family: 4, agent: false, signal: AbortSignal.timeout(8000)}, res => {
      const status = res.statusCode || 502;
      if (status !== 200) {
        res.resume();
        resolve(new Response(null, {status}));
        return;
      }
      const chunks: Buffer[] = [];
      res.on('data', chunk => chunks.push(chunk));
      res.on('error', reject);
      res.on('end', () => resolve(new Response(Buffer.concat(chunks))));
    });
    req.on('error', reject);
  });
}

async function requestList(address: string, token: string): Promise<Response> {
  const headers = { Authorization: 'Bearer ' + token, Accept: 'application/json' };
  let url: URL;
  try { url = new URL(address); } catch (error) { throw connectionError(error); }
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) {
    throw new GpsSyncError('tracker_config', 'Controleer het Traccar-serveradres.');
  }
  try {
    return await fetch(url.href, {headers, cache: 'no-store', signal: AbortSignal.timeout(8000)});
  } catch (error) {
    const first = connectionError(error);
    if (!/^tracker_(network|eai_again|enetunreach|ehostunreach|econnreset|econnrefused|etimedout|enotfound)$/.test(first.reason)) throw first;
    try { return await ipv4Request(url, headers); }
    catch (retryError) {
      const second = connectionError(retryError);
      throw second.reason === 'tracker_network' ? first : second;
    }
  }
}

export async function traccarList<T>(path: string): Promise<T[]> {
  const token = process.env.TRACCAR_API_TOKEN?.trim();
  const server = process.env.TRACCAR_SERVER_URL?.trim().replace(/\/+$/, '').replace(/\/api$/, '');
  if (!token || !server) throw new GpsSyncError('tracker_config', 'Controleer de Traccar-server en het API-token.');
  for (let attempt = 0; ; attempt++) {
    const response = await requestList(server + path, token);
    if (!attempt && [502, 503, 504].includes(response.status)) {
      await new Promise(resolve => setTimeout(resolve, 300));
      continue;
    }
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
