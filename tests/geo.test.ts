import { describe, it, expect } from 'vitest';
import { buildTrack, computeStreetCoverage, circlePolygon, polygonArea, normalizePolygon, clipLineToPolygon, lineLength, LngLat } from '../server/services/geo';

const base: LngLat = [-43.18, -22.9];
const t0 = Date.parse('2026-01-01T12:00:00Z');
const params = { maxAccuracyM: 30, maxGapSeconds: 120, maxGapMeters: 150, maxSpeedKmh: 60 };
const pt = (i: number, dLng: number, extra: Partial<{ acc: number | null; dt: number; accepted: boolean; dLat: number }> = {}) => ({
  lng: base[0] + dLng, lat: base[1] + (extra.dLat ?? 0), accuracy_m: extra.acc === undefined ? 8 : extra.acc,
  captured_at: new Date(t0 + (extra.dt ?? i * 5000)).toISOString(), accepted: extra.accepted ?? true,
});

describe('geo: percurso', () => {
  it('não liga pontos medidos separados por uma falha de sinal longa', () => {
    // ~500 m em 10 minutos sem pontos
    const pts = [pt(0, 0), pt(1, 0.00005), pt(2, 0.0001), pt(3, 0.005, { dt: 10 * 60_000 }), pt(4, 0.00505, { dt: 10 * 60_000 + 5000 })];
    const t = buildTrack(pts, params);
    expect(t.segments.length).toBe(2);
    expect(t.gaps).toBe(1);
    expect(t.bridges).toHaveLength(0); // sem parâmetros de trecho estimado
  });
  it('registra o trecho sem sinal para ligar como estimado', () => {
    const pts = [pt(0, 0), pt(1, 0.00005), pt(2, 0.0001), pt(3, 0.005, { dt: 10 * 60_000 }), pt(4, 0.00505, { dt: 10 * 60_000 + 5000 })];
    const t = buildTrack(pts, { ...params, bridgeMaxMeters: 3000, bridgeMaxSeconds: 1800 });
    expect(t.bridges).toHaveLength(1);
    expect(t.bridges[0].meters).toBeGreaterThan(450);
    expect(t.bridges[0].meters).toBeLessThan(550);
    expect(t.distanceM).toBeLessThan(20); // o trecho estimado não entra na distância medida
  });
  it('parado no mesmo lugar por muito tempo continua a mesma linha', () => {
    const pts = [pt(0, 0), pt(1, 0.00005), pt(2, 0.0001, { dt: 10 * 60_000 }), pt(3, 0.00015, { dt: 10 * 60_000 + 5000 })];
    const t = buildTrack(pts, params);
    expect(t.segments.length).toBe(1);
    expect(t.gaps).toBe(0);
  });
  it('descarta pontos imprecisos, recusados e saltos impossíveis', () => {
    const pts = [pt(0, 0), pt(1, 0.00005), pt(2, 0.05), pt(3, 0.0001), pt(4, 0.00015, { acc: 80 }), pt(5, 0.0002, { accepted: false }), pt(6, 0.00025, { acc: null })];
    const t = buildTrack(pts, params);
    expect(t.discarded.jumps).toBe(1);
    expect(t.discarded.lowAccuracy).toBe(2);
    expect(t.discarded.rejected).toBe(1);
    expect(t.segments).toHaveLength(1);
    expect(t.segments[0]).toHaveLength(3);
  });
  it('mede a distância só dos trechos válidos', () => {
    const pts = Array.from({ length: 11 }, (_, i) => pt(i, i * 0.0001)); // ~10 m por ponto
    const t = buildTrack(pts, params);
    expect(t.distanceM).toBeGreaterThan(95);
    expect(t.distanceM).toBeLessThan(110);
  });
  it('de ônibus/carro (~80 km/h) a linha fica ligada no desenho do mapa, mas não na cobertura', () => {
    const pts = Array.from({ length: 10 }, (_, i) => pt(i, i * 0.0022, { dt: i * 10_000 })); // ~225 m a cada 10 s
    const desenho = buildTrack(pts, { ...params, maxSpeedKmh: 130, maxLinkMeters: 2000 });
    expect(desenho.segments).toHaveLength(1);
    expect(desenho.segments[0]).toHaveLength(10);
    expect(desenho.discarded.jumps).toBe(0);
    const estrito = buildTrack(pts, params);
    expect(estrito.discarded.jumps).toBeGreaterThan(0);
  });
});

describe('geo: parado no lugar (GPS dançando)', () => {
  // ruído "gaussiano" determinístico, em metros
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 - 0.5; };
  const noise = () => { let s = 0; for (let i = 0; i < 6; i++) s += rnd(); return s / Math.sqrt(0.5); };
  const mLng = 1 / 111320 / Math.cos((22.9 * Math.PI) / 180), mLat = 1 / 110540;
  const at = (x: number, y: number, acc: number, t: number) => ({
    lng: base[0] + x * mLng, lat: base[1] + y * mLat, accuracy_m: acc, captured_at: new Date(t0 + t).toISOString(), accepted: true,
  });
  const P = { ...params, maxAccuracyM: 65, stillRadiusM: 15 };

  it('30 minutos parado com o GPS espalhando ~20 m não desenha rabisco', () => {
    const pts = Array.from({ length: 600 }, (_, i) => at(noise() * 20, noise() * 20, 25, i * 3000));
    expect(buildTrack(pts, { ...P, stillRadiusM: 0 }).distanceM).toBeGreaterThan(5000); // sem o filtro: km de rabisco
    expect(buildTrack(pts, P).distanceM).toBeLessThan(50);
  });
  it('andando continua com a distância real (±10%)', () => {
    const pts = Array.from({ length: 150 }, (_, i) => at(i * 4 + noise() * 3, noise() * 3, 6, i * 3000));
    const d = buildTrack(pts, P).distanceM;
    expect(d).toBeGreaterThan(596 * 0.9);
    expect(d).toBeLessThan(596 * 1.1);
  });
});

describe('geo: cobertura', () => {
  const street = { id: 's', name: 'Rua', geometry: { type: 'LineString' as const, coordinates: [base, [base[0] + 0.00486, base[1]] as LngLat] }, lengthM: 0 };
  street.lengthM = lineLength(street.geometry.coordinates);
  it('percurso por metade da rua dá cobertura parcial', () => {
    const seg = Array.from({ length: 37 }, (_, i) => [base[0] + i * 0.0000675, base[1] + 0.00009] as LngLat);
    const [r] = computeStreetCoverage([street], [seg], { bufferM: 25, donePct: 80, partialPct: 20 });
    expect(r.status).toBe('PARTIAL');
    expect(r.coveredPct).toBeGreaterThan(50);
    expect(r.coveredPct).toBeLessThan(60);
  });
  it('percurso longe da rua não conta', () => {
    const seg = [[base[0], base[1] + 0.001], [base[0] + 0.004, base[1] + 0.001]] as LngLat[]; // ~110 m ao norte
    const [r] = computeStreetCoverage([street], [seg], { bufferM: 25, donePct: 80, partialPct: 20 });
    expect(r.status).toBe('PENDING');
    expect(r.coveredPct).toBe(0);
  });
  it('percurso pela rua inteira conta como percorrida', () => {
    const seg = [[base[0] - 0.0001, base[1] + 0.00005], [base[0] + 0.0049, base[1] + 0.00005]] as LngLat[];
    const [r] = computeStreetCoverage([street], [seg], { bufferM: 25, donePct: 80, partialPct: 20 });
    expect(r.status).toBe('DONE');
  });
});

describe('geo: territórios', () => {
  it('área do círculo bate com πr²', () => {
    expect(polygonArea(circlePolygon(base, 1000)) / 1e6).toBeCloseTo(Math.PI, 1);
  });
  it('recusa perímetro com bordas cruzadas', () => {
    expect(() => normalizePolygon({ type: 'Polygon', coordinates: [[[0, 0], [0.01, 0.01], [0.01, 0], [0, 0.01]]] })).toThrow(/cruzam/);
  });
  it('recorta a rua pelo território', () => {
    const pieces = clipLineToPolygon([[-43.1849, -22.9], [-43.1751, -22.9]], circlePolygon(base, 300));
    expect(pieces).toHaveLength(1);
    expect(lineLength(pieces[0])).toBeCloseTo(600, -1);
  });
});
