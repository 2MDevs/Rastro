import type { ExternalPosition, ExternalReport } from './types';

/**
 * Protocolo OsmAnd (HTTP), usado pelo app gratuito Traccar Client (iPhone e Android).
 *
 * Dois formatos chegam na mesma URL:
 *  1. Versões novas do app (9.x): POST com corpo JSON
 *     { "device_id": "...", "location": { "timestamp": "ISO", "uuid": "...", "coords": { "latitude", "longitude",
 *       "accuracy", "speed" (m/s), "heading", "altitude" }, "battery": { "level": 0..1, "is_charging" }, "is_moving" } }
 *     ("location" também pode vir como lista, quando o app envia várias posições guardadas de uma vez).
 *  2. Versões antigas e outros apps: parâmetros na URL ou no formulário
 *     ?id=...&lat=...&lon=...&timestamp=...&speed=(nós)&bearing=...&altitude=...&accuracy=...&batt=...
 *
 * Referência: https://www.traccar.org/osmand/
 */
const KNOT_TO_MPS = 0.514444;

const str = (v: unknown): string | null => {
  if (Array.isArray(v)) v = v[0];
  if (v === undefined || v === null) return null;
  const s = String(v).trim();
  return s === '' ? null : s;
};
const num = (v: unknown): number | null => {
  const s = typeof v === 'number' ? v : str(v);
  if (s === null) return null;
  const n = typeof s === 'number' ? s : Number(s);
  return Number.isFinite(n) ? n : null;
};
/** Valores negativos (-1) significam "não informado" no app */
const nonNeg = (v: unknown): number | null => { const n = num(v); return n === null || n < 0 ? null : n; };
const bool = (v: unknown): boolean | null => {
  if (typeof v === 'boolean') return v;
  const s = str(v)?.toLowerCase();
  if (s === 'true' || s === '1') return true;
  if (s === 'false' || s === '0') return false;
  return null;
};

/** Segundos ou milissegundos desde 1970, ISO 8601 ou "aaaa-mm-dd hh:mm:ss" (UTC) */
export function parseTimestamp(v: unknown): Date | null {
  if (typeof v === 'number') return new Date(v > 1e12 ? v : v * 1000);
  const s = str(v);
  if (!s) return null;
  if (/^\d+(\.\d+)?$/.test(s)) { const n = Number(s); return new Date(n > 1e12 ? n : n * 1000); }
  const m = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2}(?:\.\d+)?)$/.exec(s);
  const d = new Date(m ? `${m[1]}T${m[2]}Z` : s);
  return Number.isFinite(d.getTime()) ? d : null;
}

function fromJsonLocation(loc: any): ExternalPosition | null {
  if (!loc || typeof loc !== 'object') return null;
  const c = loc.coords ?? loc;
  const lat = num(c.latitude ?? c.lat), lng = num(c.longitude ?? c.lon ?? c.lng);
  if (lat === null || lng === null) return null;
  const capturedAt = parseTimestamp(loc.timestamp) ?? new Date();
  const level = num(loc.battery?.level);
  return {
    id: str(loc.uuid) ?? `osmand-${capturedAt.getTime()}`,
    lat, lng,
    accuracy: nonNeg(c.accuracy),
    altitude: num(c.altitude),
    speed: nonNeg(c.speed),
    heading: nonNeg(c.heading),
    capturedAt,
    valid: loc.mock !== true,
    battery: level === null || level < 0 ? null : Math.round(Math.min(level <= 1 ? level * 100 : level, 100)),
    charging: bool(loc.battery?.is_charging),
  };
}

function fromParams(q: Record<string, unknown>): ExternalPosition | null {
  let lat = num(q.lat), lng = num(q.lon ?? q.lng);
  const location = str(q.location);
  if ((lat === null || lng === null) && location) {
    const [a, b] = location.split(',').map(Number);
    if (Number.isFinite(a) && Number.isFinite(b)) { lat = a; lng = b; }
  }
  if (lat === null || lng === null) return null;
  const capturedAt = parseTimestamp(q.timestamp) ?? new Date();
  const speedKn = nonNeg(q.speed);
  const batt = num(q.batt);
  return {
    id: `osmand-${capturedAt.getTime()}`,
    lat, lng,
    accuracy: nonNeg(q.accuracy),
    altitude: num(q.altitude),
    speed: speedKn === null ? null : speedKn * KNOT_TO_MPS,
    heading: nonNeg(q.bearing ?? q.heading),
    capturedAt,
    valid: bool(q.valid) !== false,
    battery: batt === null || batt < 0 ? null : Math.round(Math.min(batt, 100)),
    charging: bool(q.charge),
  };
}

export function parseOsmAnd(query: Record<string, unknown>, body: unknown): ExternalReport {
  const b: any = body && typeof body === 'object' && !Buffer.isBuffer(body) ? body : {};
  const deviceId = str(b.device_id) ?? str(b.deviceid) ?? str(b.id) ?? str(query.id) ?? str(query.deviceid);
  const rawLocations = b.location ?? b.locations;
  if (rawLocations !== undefined) {
    const list = Array.isArray(rawLocations) ? rawLocations : [rawLocations];
    return { deviceId, positions: list.map(fromJsonLocation).filter((p): p is ExternalPosition => p !== null) };
  }
  const p = fromParams({ ...b, ...query });
  return { deviceId, positions: p ? [p] : [] };
}
