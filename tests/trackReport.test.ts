import { describe, it, expect } from 'vitest';
import { LngLat } from '../server/services/geo';
import { bandOf, speedRuns, StreetIndex, streetVisits, trackEdges, StreetWay } from '../server/services/trackReport';

// ~1 m em graus perto do Rio (lat -22.9)
const M_LAT = 1 / 111_195;
const M_LNG = 1 / (111_195 * Math.cos((22.9 * Math.PI) / 180));
const o: LngLat = [-43.3, -22.75];
const at = (east: number, north: number): LngLat => [o[0] + east * M_LNG, o[1] + north * M_LAT];

/** Percurso: anda a pé pela Rua das Rosas (leste), vira na Rua das Flores (norte) e entra de carro na Av. São Bernardo */
function route() {
  const pts: LngLat[] = []; const ts: number[] = [];
  let t = 0;
  for (let e = 0; e <= 200; e += 7) { pts.push(at(e, 0)); ts.push(t); t += 5000; }             // a pé ~5 km/h
  for (let n = 7; n <= 200; n += 7) { pts.push(at(200, n)); ts.push(t); t += 5000; }           // a pé ~5 km/h
  for (let n = 256; n <= 1200; n += 56) { pts.push(at(200, n)); ts.push(t); t += 5000; }       // carro ~40 km/h
  return { segments: [pts], times: [ts] };
}
const ways: StreetWay[] = [
  { id: 1, name: 'Rua das Rosas', highway: 'residential', coordinates: [at(-50, 3), at(260, 3)] },
  { id: 2, name: 'Rua das Flores', highway: 'residential', coordinates: [at(203, -50), at(203, 220)] },
  { id: 3, name: 'Avenida São Bernardo', highway: 'primary', coordinates: [at(203, 220), at(203, 1300)] },
  { id: 4, name: 'Rua Paralela', highway: 'residential', coordinates: [at(-50, 80), at(150, 80)] },
];

describe('relatório do trecho: velocidade', () => {
  it('faixas de velocidade', () => {
    expect(bandOf(0.5)).toBe('STOPPED');
    expect(bandOf(5)).toBe('UP_TO_10');
    expect(bandOf(15)).toBe('10_20');
    expect(bandOf(40)).toBe('30_50');
    expect(bandOf(70)).toBe('OVER_50');
  });
  it('mostra onde acelerou: a pé até 10 km/h, depois 30 a 50 km/h', () => {
    const r = route();
    const runs = speedRuns(trackEdges(r.segments, r.times));
    expect(runs.map((x) => x.band)).toEqual(['UP_TO_10', '30_50']);
    expect(runs[1].change).toBe('UP');
    expect(runs[0].avgKmh).toBeGreaterThan(4);
    expect(runs[0].avgKmh).toBeLessThan(6);
    expect(runs[1].avgKmh).toBeGreaterThan(30);
  });
  it('freada curta no sinal não vira trecho separado', () => {
    const pts: LngLat[] = []; const ts: number[] = [];
    let t = 0, n = 0;
    for (let i = 0; i < 40; i++) {
      const v = i >= 20 && i < 22 ? 0 : 56; // 10 s parado no meio de 200 s a 40 km/h
      n += v; pts.push(at(0, n)); ts.push(t); t += 5000;
    }
    const runs = speedRuns(trackEdges([pts], [ts]));
    expect(runs).toHaveLength(1);
  });
  it('parada longa aparece como desacelerou e depois acelerou', () => {
    const pts: LngLat[] = []; const ts: number[] = [];
    let t = 0, n = 0;
    for (let i = 0; i < 30; i++) { n += 7; pts.push(at(0, n)); ts.push(t); t += 5000; }
    pts.push(at(0, n + 0.6)); ts.push(t + 120_000); t += 125_000;                            // 2 min parado
    for (let i = 0; i < 30; i++) { n += 7; pts.push(at(0, n + 0.6)); ts.push(t); t += 5000; }
    const runs = speedRuns(trackEdges([pts], [ts]));
    expect(runs.map((x) => x.band)).toEqual(['UP_TO_10', 'STOPPED', 'UP_TO_10']);
    expect(runs.map((x) => x.change)).toEqual([null, 'DOWN', 'UP']);
  });
});

describe('relatório do trecho: ruas em sequência', () => {
  it('lista as ruas na ordem em que passou', () => {
    const r = route();
    const edges = trackEdges(r.segments, r.times);
    const v = streetVisits(r.segments, r.times, edges, new StreetIndex(ways, o));
    expect(v.map((x) => x.name)).toEqual(['Rua das Rosas', 'Rua das Flores', 'Avenida São Bernardo']);
    expect(v[0].distanceM).toBeGreaterThan(180);
    expect(v[2].avgKmh).toBeGreaterThan(30);
  });
  it('sem as ruas do mapa, devolve um trecho sem nome', () => {
    const r = route();
    const v = streetVisits(r.segments, r.times, trackEdges(r.segments, r.times), null);
    expect(v).toHaveLength(1);
    expect(v[0].name).toBeNull();
  });
});
