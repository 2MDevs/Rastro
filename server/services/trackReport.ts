import { pool, tx } from '../db';
import { getValue } from '../settings';
import { haversine, LngLat, LocalProjection, simplifyLine } from './geo';
import { displayTrackParams, sessionTrack } from './coverage';

/**
 * Relatório do trecho percorrido:
 * - velocidade do percurso (média em movimento, máxima, tempo parado);
 * - trechos de velocidade parecida, na ordem, mostrando onde o divulgador acelerou e onde desacelerou;
 * - ruas por onde ele passou, em sequência (Rua das Rosas, depois Rua das Flores...).
 *
 * Tudo sai dos pontos brutos (gps_points), com o mesmo tratamento do desenho do mapa, e fica gravado nas
 * tabelas session_speed_runs e session_street_visits (e no resumo em tracking_sessions) para consulta.
 * Os nomes das ruas vêm do OpenStreetMap (Overpass), uma consulta por cálculo.
 */

// ------------------------------------------------------------------ faixas de velocidade
export const SPEED_BANDS = [
  { key: 'STOPPED', label: 'Parado', maxKmh: 1.5 },
  { key: 'UP_TO_10', label: 'Até 10 km/h', maxKmh: 10 },
  { key: '10_20', label: '10 a 20 km/h', maxKmh: 20 },
  { key: '20_30', label: '20 a 30 km/h', maxKmh: 30 },
  { key: '30_50', label: '30 a 50 km/h', maxKmh: 50 },
  { key: 'OVER_50', label: 'Acima de 50 km/h', maxKmh: Infinity },
] as const;
export type SpeedBand = (typeof SPEED_BANDS)[number]['key'];
export const bandIndex = (b: SpeedBand) => SPEED_BANDS.findIndex((x) => x.key === b);
export function bandOf(kmh: number): SpeedBand {
  return (SPEED_BANDS.find((b) => kmh < b.maxKmh) ?? SPEED_BANDS[SPEED_BANDS.length - 1]).key;
}

/** Trechos de velocidade mais curtos que isto são juntados ao vizinho (GPS oscilando, freada no sinal) */
const MIN_RUN_SECONDS = 20;
/** Janela usada para medir a velocidade de cada trecho entre dois pontos */
const SPEED_WINDOW_SECONDS = 20;
/** Distância máxima do ponto até a rua para dizer que a pessoa estava nela */
export const STREET_MATCH_M = 30;

interface Edge { a: LngLat; b: LngLat; t0: number; t1: number; dist: number; kmh: number; seg: number; v: number }

/** Trechos entre pontos seguidos, com velocidade medida numa janela de ~20 s (o GPS oscila ponto a ponto) */
export function trackEdges(segments: LngLat[][], times: number[][]): Edge[] {
  const out: Edge[] = [];
  let v = 0; // índice global do vértice de chegada
  segments.forEach((seg, s) => {
    const t = times[s];
    const cum: number[] = [0];
    for (let i = 1; i < seg.length; i++) cum.push(cum[i - 1] + haversine(seg[i - 1], seg[i]));
    v++; // primeiro vértice do trecho
    for (let i = 1; i < seg.length; i++, v++) {
      let j = i - 1, k = i;
      // amplia a janela para os dois lados, alternando, até cobrir ~20 s
      while ((t[k] - t[j]) / 1000 < SPEED_WINDOW_SECONDS && (j > 0 || k < seg.length - 1)) {
        const left = j > 0 ? t[i - 1] - t[j - 1] : Infinity;
        const right = k < seg.length - 1 ? t[k + 1] - t[i] : Infinity;
        if (left <= right) j--; else k++;
      }
      const dt = (t[k] - t[j]) / 1000;
      const kmh = dt > 0 ? ((cum[k] - cum[j]) / dt) * 3.6 : 0;
      out.push({ a: seg[i - 1], b: seg[i], t0: t[i - 1], t1: t[i], dist: cum[i] - cum[i - 1], kmh, seg: s, v });
    }
  });
  return out;
}

export interface SpeedRun {
  band: SpeedBand; change: 'UP' | 'DOWN' | null; startedAt: number; endedAt: number;
  distanceM: number; avgKmh: number; maxKmh: number; coordinates: LngLat[];
}

/** Junta os trechos entre pontos em trechos de velocidade parecida, sem picos curtos */
export function speedRuns(edges: Edge[]): SpeedRun[] {
  type R = { band: SpeedBand; edges: Edge[] };
  const runs: R[] = [];
  for (const e of edges) {
    const band = bandOf(e.kmh);
    const last = runs[runs.length - 1];
    if (last && last.band === band && last.edges[last.edges.length - 1].seg === e.seg) last.edges.push(e);
    else runs.push({ band, edges: [e] });
  }
  const secs = (r: R) => (r.edges[r.edges.length - 1].t1 - r.edges[0].t0) / 1000;
  const keep = new Set<R>();
  // junta o trecho mais curto ao vizinho de velocidade mais próxima, até não sobrar trecho curto
  for (;;) {
    let idx = -1;
    for (let i = 0; i < runs.length; i++) if (!keep.has(runs[i]) && secs(runs[i]) < MIN_RUN_SECONDS && (idx < 0 || secs(runs[i]) < secs(runs[idx]))) idx = i;
    if (idx < 0) break;
    const r = runs[idx];
    const sameSeg = (o?: R) => !!o && o.edges[0].seg === r.edges[0].seg;
    const prev = sameSeg(runs[idx - 1]) ? runs[idx - 1] : undefined;
    const next = sameSeg(runs[idx + 1]) ? runs[idx + 1] : undefined;
    if (!prev && !next) { keep.add(r); continue; } // trecho curto sozinho entre falhas de sinal: fica
    const d = (o?: R) => (o ? Math.abs(bandIndex(o.band) - bandIndex(r.band)) : Infinity);
    const into = d(prev) <= d(next) ? prev! : next!;
    if (into === prev) prev.edges.push(...r.edges); else next!.edges.unshift(...r.edges);
    runs.splice(idx, 1);
    // vizinhos que ficaram com a mesma faixa viram um trecho só
    for (let i = runs.length - 1; i > 0; i--) {
      if (runs[i].band === runs[i - 1].band && runs[i].edges[0].seg === runs[i - 1].edges[runs[i - 1].edges.length - 1].seg) {
        runs[i - 1].edges.push(...runs[i].edges); runs.splice(i, 1);
      }
    }
  }
  const out: SpeedRun[] = [];
  for (const r of runs) {
    const dist = r.edges.reduce((s, e) => s + e.dist, 0);
    const startedAt = r.edges[0].t0, endedAt = r.edges[r.edges.length - 1].t1;
    const dt = (endedAt - startedAt) / 1000;
    const prev = out[out.length - 1];
    out.push({
      band: r.band,
      change: prev ? (bandIndex(r.band) > bandIndex(prev.band) ? 'UP' : bandIndex(r.band) < bandIndex(prev.band) ? 'DOWN' : null) : null,
      startedAt, endedAt, distanceM: dist, avgKmh: dt > 0 ? (dist / dt) * 3.6 : 0,
      maxKmh: Math.max(...r.edges.map((e) => e.kmh)),
      coordinates: [r.edges[0].a, ...r.edges.map((e) => e.b)],
    });
  }
  return out;
}

/** Nome do tipo de via, para o mapa e o relatório */
export const HIGHWAY_LABEL: Record<string, string> = {
  motorway: 'Rodovia / via expressa', motorway_link: 'Acesso de rodovia', trunk: 'Rodovia', trunk_link: 'Acesso de rodovia',
  primary: 'Avenida principal', primary_link: 'Acesso de avenida', secondary: 'Via arterial', secondary_link: 'Acesso de via arterial',
  tertiary: 'Via coletora', tertiary_link: 'Acesso de via coletora', unclassified: 'Via local', residential: 'Rua residencial',
  living_street: 'Rua de pedestres e moradores', pedestrian: 'Calçadão', service: 'Via de serviço', road: 'Via',
};

// ------------------------------------------------------------------ ruas
export interface StreetWay { id: number; name: string | null; highway: string; coordinates: LngLat[] }

/** Índice das ruas por quadrícula, para achar rapidamente as ruas perto de um ponto */
export class StreetIndex {
  private proj: LocalProjection;
  private cells = new Map<string, { way: StreetWay; ax: number; ay: number; bx: number; by: number }[]>();
  private size = 50;
  constructor(ways: StreetWay[], ref: LngLat) {
    this.proj = new LocalProjection(ref[1], ref[0]);
    for (const w of ways) {
      for (let i = 1; i < w.coordinates.length; i++) {
        const [ax, ay] = this.proj.toXY(w.coordinates[i - 1]);
        const [bx, by] = this.proj.toXY(w.coordinates[i]);
        const s = { way: w, ax, ay, bx, by };
        for (let cx = Math.floor(Math.min(ax, bx) / this.size); cx <= Math.floor(Math.max(ax, bx) / this.size); cx++)
          for (let cy = Math.floor(Math.min(ay, by) / this.size); cy <= Math.floor(Math.max(ay, by) / this.size); cy++) {
            const k = `${cx},${cy}`;
            (this.cells.get(k) ?? this.cells.set(k, []).get(k)!).push(s);
          }
      }
    }
  }
  /** Ruas a até `radius` metros do ponto, por nome (a mais perto de cada uma) */
  near(p: LngLat, radius = STREET_MATCH_M): Map<string, { way: StreetWay; d: number }> {
    const [x, y] = this.proj.toXY(p);
    const out = new Map<string, { way: StreetWay; d: number }>();
    const r = Math.ceil(radius / this.size);
    const cx0 = Math.floor(x / this.size), cy0 = Math.floor(y / this.size);
    for (let cx = cx0 - r; cx <= cx0 + r; cx++) for (let cy = cy0 - r; cy <= cy0 + r; cy++) {
      for (const s of this.cells.get(`${cx},${cy}`) ?? []) {
        const dx = s.bx - s.ax, dy = s.by - s.ay;
        const len2 = dx * dx + dy * dy;
        const u = len2 ? Math.max(0, Math.min(1, ((x - s.ax) * dx + (y - s.ay) * dy) / len2)) : 0;
        const d = Math.hypot(x - (s.ax + u * dx), y - (s.ay + u * dy));
        if (d > radius) continue;
        const key = streetKey(s.way);
        const cur = out.get(key);
        if (!cur || d < cur.d) out.set(key, { way: s.way, d });
      }
    }
    return out;
  }
}
export const streetKey = (w: StreetWay) => (w.name ? w.name.trim().toLowerCase() : `way:${w.id}`);

export interface StreetVisit {
  name: string | null; osmWayId: number | null; highway: string | null;
  startedAt: number; endedAt: number; distanceM: number; avgKmh: number; maxKmh: number; from: LngLat; to: LngLat;
}

/**
 * Rua de cada ponto, com folga nos cruzamentos: a pessoa só "muda de rua" quando outra rua fica mais perto em
 * 2 pontos seguidos (ou ela já se afastou da rua atual). Pontos longe de qualquer rua ficam sem nome.
 */
export function streetVisits(segments: LngLat[][], times: number[][], edges: Edge[], index: StreetIndex | null): StreetVisit[] {
  const verts: { p: LngLat; t: number }[] = [];
  segments.forEach((seg, s) => seg.forEach((p, i) => verts.push({ p, t: times[s][i] })));
  if (!verts.length) return [];
  type Lab = { key: string | null; way: StreetWay | null };
  const labels: Lab[] = [];
  let cur: Lab = { key: null, way: null };
  let pending: { lab: Lab; n: number } | null = null;
  for (let i = 0; i < verts.length; i++) {
    const near = index ? index.near(verts[i].p) : new Map();
    let best: Lab = { key: null, way: null }, bestD = Infinity;
    for (const [k, v] of near) if (v.d < bestD) { bestD = v.d; best = { key: k, way: v.way }; }
    const curHere = cur.key ? near.get(cur.key) : undefined;
    let want: Lab;
    if (curHere && (best.key === cur.key || curHere.d <= bestD + 10)) want = cur; // continua na mesma rua
    else want = best;
    if (i === 0 || want.key === cur.key) { cur = want.key === cur.key && cur.way ? cur : want; pending = null; }
    else {
      pending = pending && pending.lab.key === want.key ? { lab: want, n: pending.n + 1 } : { lab: want, n: 1 };
      // troca confirmada: 2 pontos seguidos, ou a rua atual já ficou para trás
      if (pending.n >= 2 || !curHere) {
        const back = pending.n - 1; // o ponto anterior já estava na rua nova
        for (let j = 1; j <= back; j++) labels[i - j] = pending.lab;
        cur = pending.lab; pending = null;
      }
    }
    labels.push(cur);
  }
  // edge (v-1 → v) pertence à rua do vértice de chegada
  const visits: (StreetVisit & { key: string | null })[] = [];
  const edgeByV = new Map(edges.map((e) => [e.v, e]));
  for (let i = 0; i < verts.length; i++) {
    const lab = labels[i];
    const e = edgeByV.get(i);
    const last = visits[visits.length - 1];
    if (!last || last.key !== lab.key) {
      visits.push({ key: lab.key, name: lab.way?.name ?? null, osmWayId: lab.way?.id ?? null, highway: lab.way?.highway ?? null,
        startedAt: verts[i].t, endedAt: verts[i].t, distanceM: 0, avgKmh: 0, maxKmh: 0, from: verts[i].p, to: verts[i].p });
      // a passagem entre as ruas (do último ponto da anterior até este) conta na rua nova
      if (e) { const v = visits[visits.length - 1]; v.startedAt = e.t0; v.from = e.a; v.distanceM += e.dist; v.maxKmh = Math.max(v.maxKmh, e.kmh); }
    } else {
      last.endedAt = verts[i].t; last.to = verts[i].p;
      if (e) { last.distanceM += e.dist; last.maxKmh = Math.max(last.maxKmh, e.kmh); }
    }
  }
  // passagens muito curtas (cruzar uma rua, ponto no cruzamento) somem; a mesma rua dos dois lados vira uma só
  const keep = visits.filter((v, i) => v.distanceM >= 15 || visits.length === 1 || (i === 0 && v.key) || (v.endedAt - v.startedAt) >= 60_000);
  const merged: typeof visits = [];
  for (const v of keep) {
    const last = merged[merged.length - 1];
    if (last && last.key === v.key) {
      last.endedAt = v.endedAt; last.to = v.to; last.distanceM += v.distanceM; last.maxKmh = Math.max(last.maxKmh, v.maxKmh);
    } else merged.push({ ...v });
  }
  return merged.map(({ key: _k, ...v }) => {
    const dt = (v.endedAt - v.startedAt) / 1000;
    return { ...v, avgKmh: dt > 0 ? (v.distanceM / dt) * 3.6 : 0 };
  });
}

export interface TrackPiece { street: string | null; highway: string | null; band: SpeedBand; startedAt: number; endedAt: number; distanceM: number; avgKmh: number; maxKmh: number; coordinates: LngLat[] }

/** Pedaços do percurso com a mesma rua e a mesma faixa de velocidade, para mostrar no mapa a velocidade em cada rua */
export function trackPieces(edges: Edge[], runs: SpeedRun[], visits: StreetVisit[]): TrackPiece[] {
  const runOf = (e: Edge) => { const i = runs.findIndex((r) => e.t0 >= r.startedAt && e.t1 <= r.endedAt); return i < 0 ? 0 : i; };
  const visitOf = (e: Edge) => { let k = -1; visits.forEach((v, i) => { if (v.startedAt <= e.t0) k = i; }); return k; };
  const out: (TrackPiece & { key: string; seg: number })[] = [];
  for (const e of edges) {
    const ri = runOf(e), vi = visitOf(e);
    const key = `${ri}|${vi}`;
    const last = out[out.length - 1];
    if (last && last.key === key && last.seg === e.seg) {
      last.coordinates.push(e.b); last.endedAt = e.t1; last.distanceM += e.dist; last.maxKmh = Math.max(last.maxKmh, e.kmh);
    } else {
      const v = visits[vi];
      out.push({ key, seg: e.seg, street: v?.name ?? null, highway: v?.highway ?? null, band: runs[ri]?.band ?? bandOf(e.kmh),
        startedAt: e.t0, endedAt: e.t1, distanceM: e.dist, avgKmh: 0, maxKmh: e.kmh, coordinates: [e.a, e.b] });
    }
  }
  return out.map(({ key: _k, seg: _s, ...p }) => {
    const dt = (p.endedAt - p.startedAt) / 1000;
    return { ...p, avgKmh: dt > 0 ? (p.distanceM / dt) * 3.6 : 0 };
  });
}

/** Ruas do OpenStreetMap a até ~40 m do percurso (consulta ao Overpass) */
export async function fetchStreetsAlong(segments: LngLat[][]): Promise<StreetWay[]> {
  const url = await getValue('OVERPASS_URL');
  if (!url) throw new Error('Overpass não configurado');
  const pts = segments.flatMap((s) => (s.length > 2 ? simplifyLine(s, 15) : s));
  const chunks: LngLat[][] = [];
  for (let i = 0; i < pts.length; i += 150) chunks.push(pts.slice(i, i + 151));
  const types = 'motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street|pedestrian|road|service|motorway_link|trunk_link|primary_link|secondary_link|tertiary_link';
  const parts = chunks.map((c) => `way["highway"~"^(${types})$"](around:${STREET_MATCH_M + 10},${c.map(([lng, lat]) => `${lat.toFixed(6)},${lng.toFixed(6)}`).join(',')});`);
  const query = `[out:json][timeout:60];(${parts.join('')});out tags geom;`;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 70_000);
  let data: any;
  try {
    const resp = await fetch(url, {
      method: 'POST', signal: ctrl.signal,
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': 'RASTRO/1.0 (Hummm! Pizzas - TI; plataforma interna)' },
      body: new URLSearchParams({ data: query }).toString(),
    });
    if (!resp.ok) throw new Error(`Overpass respondeu ${resp.status}`);
    data = await resp.json();
  } finally {
    clearTimeout(timer);
  }
  const ways: StreetWay[] = [];
  for (const el of data?.elements ?? []) {
    if (el.type !== 'way' || !Array.isArray(el.geometry) || el.geometry.length < 2) continue;
    const name = typeof el.tags?.name === 'string' ? el.tags.name.slice(0, 200) : null;
    const highway = String(el.tags?.highway ?? 'road');
    if (!name && highway === 'service') continue; // estacionamentos e acessos sem nome confundem mais que ajudam
    ways.push({ id: Number(el.id), name, highway, coordinates: el.geometry.map((g: any) => [g.lon, g.lat] as LngLat) });
  }
  return ways;
}

// ------------------------------------------------------------------ cálculo e gravação
export interface SessionReport {
  status: 'OK' | 'NO_STREETS' | 'NO_DATA';
  computedAt: string | null;
  avgSpeedKmh: number | null; maxSpeedKmh: number | null; movingSeconds: number; stoppedSeconds: number;
  bands: { band: SpeedBand; label: string; seconds: number; distanceM: number }[];
  speedRuns: { seq: number; band: SpeedBand; label: string; change: 'UP' | 'DOWN' | null; startedAt: string; endedAt: string; distanceM: number; avgKmh: number; maxKmh: number; street: string | null; coordinates: LngLat[] }[];
  pieces: { seq: number; street: string | null; highway: string | null; highwayLabel: string | null; band: SpeedBand; label: string; startedAt: string; endedAt: string; distanceM: number; avgKmh: number; maxKmh: number; coordinates: LngLat[] }[];
  streets: { seq: number; name: string | null; highway: string | null; highwayLabel: string | null; startedAt: string; endedAt: string; distanceM: number; avgKmh: number; maxKmh: number; from: LngLat; to: LngLat }[];
}

const r1 = (n: number) => Math.round(n * 10) / 10;

export async function computeSessionReport(sessionId: string): Promise<void> {
  const params = await displayTrackParams(); // aceita a velocidade de carro (carro de som, ônibus)
  const track = await sessionTrack(sessionId, params);
  const { rows: cnt } = await pool.query('SELECT points_count FROM tracking_sessions WHERE id = $1', [sessionId]);
  const edges = trackEdges(track.segments, track.times);
  let ways: StreetWay[] | null = null;
  if (edges.length) {
    try { ways = await fetchStreetsAlong(track.segments); }
    catch (err: any) { console.error('[RELATÓRIO] ruas', sessionId, err?.message); }
  }
  const index = ways && edges.length ? new StreetIndex(ways, edges[0].a) : null;
  const runs = speedRuns(edges);
  const visits = edges.length ? streetVisits(track.segments, track.times, edges, index) : [];
  const pieces = trackPieces(edges, runs, visits);
  const moving = edges.filter((e) => bandOf(e.kmh) !== 'STOPPED');
  const movingS = moving.reduce((s, e) => s + (e.t1 - e.t0) / 1000, 0);
  const stoppedS = edges.reduce((s, e) => s + (e.t1 - e.t0) / 1000, 0) - movingS;
  const movingM = moving.reduce((s, e) => s + e.dist, 0);
  const status = !edges.length ? 'NO_DATA' : index ? 'OK' : 'NO_STREETS';
  // rua onde cada trecho de velocidade começou
  const streetAt = (t: number) => visits.find((v) => t >= v.startedAt && t < v.endedAt)?.name ?? visits.find((v) => t <= v.endedAt)?.name ?? null;

  await tx(async (db) => {
    await db.query('DELETE FROM session_speed_runs WHERE session_id = $1', [sessionId]);
    await db.query('DELETE FROM session_street_visits WHERE session_id = $1', [sessionId]);
    await db.query('DELETE FROM session_track_pieces WHERE session_id = $1', [sessionId]);
    for (const [i, p] of pieces.entries()) {
      await db.query(
        `INSERT INTO session_track_pieces (session_id, seq, street_name, highway, band, started_at, ended_at, distance_m, avg_speed_kmh, max_speed_kmh, geometry)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
        [sessionId, i + 1, p.street, p.highway, p.band, new Date(p.startedAt), new Date(p.endedAt), r1(p.distanceM), r1(p.avgKmh), r1(p.maxKmh), JSON.stringify(p.coordinates)]
      );
    }
    for (const [i, r] of runs.entries()) {
      await db.query(
        `INSERT INTO session_speed_runs (session_id, seq, band, change, started_at, ended_at, distance_m, avg_speed_kmh, max_speed_kmh, street_name, start_lat, start_lng, geometry)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
        [sessionId, i + 1, r.band, r.change, new Date(r.startedAt), new Date(r.endedAt), r1(r.distanceM), r1(r.avgKmh), r1(r.maxKmh),
          streetAt(r.startedAt), r.coordinates[0][1], r.coordinates[0][0], JSON.stringify(r.coordinates)]
      );
    }
    for (const [i, v] of visits.entries()) {
      await db.query(
        `INSERT INTO session_street_visits (session_id, seq, street_name, osm_way_id, highway, started_at, ended_at, distance_m, avg_speed_kmh, max_speed_kmh, start_lat, start_lng, end_lat, end_lng)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
        [sessionId, i + 1, v.name, v.osmWayId, v.highway, new Date(v.startedAt), new Date(v.endedAt), r1(v.distanceM), r1(v.avgKmh), r1(v.maxKmh),
          v.from[1], v.from[0], v.to[1], v.to[0]]
      );
    }
    await db.query(
      `UPDATE tracking_sessions SET avg_speed_kmh = $2, max_speed_kmh = $3, moving_seconds = $4, stopped_seconds = $5,
              report_points = $6, report_status = $7, report_computed_at = NOW() WHERE id = $1`,
      [sessionId, movingS > 0 ? r1((movingM / movingS) * 3.6) : null, edges.length ? r1(Math.max(...edges.map((e) => e.kmh))) : null,
        Math.round(movingS), Math.round(stoppedS), cnt[0]?.points_count ?? 0, status]
    );
  });
}

const running = new Map<string, Promise<void>>();
/** Calcula (uma vez por vez por percurso) */
export function ensureSessionReport(sessionId: string): Promise<void> {
  const cur = running.get(sessionId);
  if (cur) return cur;
  const p = computeSessionReport(sessionId).finally(() => running.delete(sessionId));
  running.set(sessionId, p);
  return p;
}

/** Recalcula em segundo plano (ao finalizar o percurso) */
export function scheduleSessionReport(sessionId: string, delayMs = 5000) {
  const t = setTimeout(() => { ensureSessionReport(sessionId).catch((err) => console.error('[RELATÓRIO]', sessionId, err?.message)); }, delayMs);
  t.unref?.();
}

/** O relatório guardado ainda vale? (chegaram pontos depois; percurso em andamento recalcula no máximo a cada 2 min) */
export function reportIsStale(s: any): boolean {
  if (!s.report_computed_at) return true;
  if (s.report_points === s.points_count && s.report_status !== 'NO_STREETS') return false;
  const age = Date.now() - new Date(s.report_computed_at).getTime();
  if (s.report_status === 'NO_STREETS' && s.report_points === s.points_count) return age > 10 * 60_000; // tenta as ruas de novo
  return s.status === 'IN_PROGRESS' ? age > 2 * 60_000 : true;
}

export async function loadSessionReport(sessionId: string): Promise<SessionReport> {
  const { rows: s } = await pool.query('SELECT * FROM tracking_sessions WHERE id = $1', [sessionId]);
  const { rows: runs } = await pool.query('SELECT * FROM session_speed_runs WHERE session_id = $1 ORDER BY seq', [sessionId]);
  const { rows: visits } = await pool.query('SELECT * FROM session_street_visits WHERE session_id = $1 ORDER BY seq', [sessionId]);
  const { rows: pieces } = await pool.query('SELECT * FROM session_track_pieces WHERE session_id = $1 ORDER BY seq', [sessionId]);
  const iso = (d: any) => new Date(d).toISOString();
  const bands = SPEED_BANDS.map((b) => {
    const rs = runs.filter((r) => r.band === b.key);
    return { band: b.key as SpeedBand, label: b.label, seconds: Math.round(rs.reduce((a, r) => a + (+r.ended_at - +r.started_at) / 1000, 0)), distanceM: Math.round(rs.reduce((a, r) => a + Number(r.distance_m), 0)) };
  });
  return {
    status: (s[0]?.report_status ?? 'NO_DATA') as SessionReport['status'],
    computedAt: s[0]?.report_computed_at ? iso(s[0].report_computed_at) : null,
    avgSpeedKmh: s[0]?.avg_speed_kmh ?? null, maxSpeedKmh: s[0]?.max_speed_kmh ?? null,
    movingSeconds: s[0]?.moving_seconds ?? 0, stoppedSeconds: s[0]?.stopped_seconds ?? 0,
    bands,
    speedRuns: runs.map((r) => ({
      seq: r.seq, band: r.band, label: SPEED_BANDS.find((b) => b.key === r.band)?.label ?? r.band, change: r.change,
      startedAt: iso(r.started_at), endedAt: iso(r.ended_at), distanceM: Math.round(r.distance_m), avgKmh: r.avg_speed_kmh, maxKmh: r.max_speed_kmh,
      street: r.street_name, coordinates: r.geometry,
    })),
    pieces: pieces.map((p) => ({
      seq: p.seq, street: p.street_name, highway: p.highway, highwayLabel: p.highway ? HIGHWAY_LABEL[p.highway] ?? null : null,
      band: p.band, label: SPEED_BANDS.find((b) => b.key === p.band)?.label ?? p.band,
      startedAt: iso(p.started_at), endedAt: iso(p.ended_at), distanceM: Math.round(p.distance_m), avgKmh: p.avg_speed_kmh, maxKmh: p.max_speed_kmh, coordinates: p.geometry,
    })),
    streets: visits.map((v) => ({
      seq: v.seq, name: v.street_name, highway: v.highway, highwayLabel: v.highway ? HIGHWAY_LABEL[v.highway] ?? null : null, startedAt: iso(v.started_at), endedAt: iso(v.ended_at),
      distanceM: Math.round(v.distance_m), avgKmh: v.avg_speed_kmh, maxKmh: v.max_speed_kmh, from: [v.start_lng, v.start_lat], to: [v.end_lng, v.end_lat],
    })),
  };
}
