import { describe, expect, it, vi } from 'vitest';
import { at, coverageWalk, emptyGraph, link } from '../src/pages/auth/fieldStory';

vi.mock('maplibre-gl', () => ({ default: {} }));
const { anaStory, carStory } = await import('../src/pages/auth/LoginMap');

/** Quadras de ~110 m: ruas horizontais e verticais, cada uma uma linha só (como nas tiles) */
function gridMap(n = 40, step = 0.001) {
  const lng0 = -43.4925, lat0 = -23.0365;
  const feats: any[] = [];
  for (let i = 0; i <= n; i++) {
    const h = [], v = [];
    for (let j = 0; j <= n; j++) { h.push([lng0 + j * step, lat0 + i * step]); v.push([lng0 + i * step, lat0 + j * step]); }
    feats.push({ geometry: { type: 'LineString', coordinates: h }, properties: {} });
    feats.push({ geometry: { type: 'LineString', coordinates: v }, properties: {} });
  }
  return { querySourceFeatures: () => feats } as any;
}

describe('simulação do login: panfleteira cobrindo o território', () => {
  it('a Ana faz zigue-zague: ida numa rua, volta na paralela, sem repetir trecho', () => {
    const s = anaStory();
    const len = s.cum[s.cum.length - 1];
    expect(len).toBeGreaterThan(1200);
    expect(len).toBeLessThan(3000);
    const seen = new Set<string>();
    for (let i = 1; i < s.path.length; i++) {
      const k = [s.path[i - 1], s.path[i]].map((p) => p.join(',')).sort().join('|');
      expect(seen.has(k)).toBe(false);
      seen.add(k);
    }
    // as idas e voltas são longas (linhas que dá para ver), não um vaivém curto
    const west = s.path.filter((p) => p[0] < -43.4625).length, east = s.path.filter((p) => p[0] > -43.4585).length;
    expect(west).toBeGreaterThanOrEqual(2);
    expect(east).toBeGreaterThanOrEqual(2);
    expect(at(s, 0).coverage).toBe(0);
    expect(at(s, len).coverage).toBeCloseTo(1, 5);
    expect(carStory(gridMap())).not.toBeNull();
  });

  it('cobertura nunca diminui ao longo do percurso', () => {
    const g = emptyGraph();
    for (let i = 0; i < 5; i++) for (let j = 0; j < 5; j++) {
      if (i < 4) link(g, `${i},${j}`, [i, j], `${i + 1},${j}`, [i + 1, j]);
      if (j < 4) link(g, `${i},${j}`, [i, j], `${i},${j + 1}`, [i, j + 1]);
    }
    const s = coverageWalk(g, (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]), '0,0')!;
    let last = 0;
    for (let d = 0; d <= s.cum[s.cum.length - 1]; d += 0.5) { const c = at(s, d).coverage; expect(c).toBeGreaterThanOrEqual(last - 1e-9); last = c; }
    expect(last).toBeCloseTo(1, 5);
  });

  it('sem ruas suficientes, devolve null (fica a ilustração)', () => {
    expect(carStory({ querySourceFeatures: () => [] } as any)).toBeNull();
  });
});

describe('costura das ruas cortadas nas bordas das tiles', () => {
  it('liga a ponta solta ao meio do outro pedaço da mesma rua', async () => {
    const { healSeams } = await import('../src/pages/auth/fieldStory');
    const g = emptyGraph();
    // rua cortada em x=5: pedaço A vai até 5.0, pedaço B começa em 4.0 (sobreposição do buffer)
    link(g, 'a0', [0, 0], 'a1', [5, 0]);
    link(g, 'b0', [4, 0], 'b1', [10, 0]);
    healSeams(g, (p, q) => Math.hypot(q[0] - p[0], q[1] - p[1]), 0.1);
    const s = coverageWalk(g, (p, q) => Math.hypot(q[0] - p[0], q[1] - p[1]), 'a0')!;
    expect(s.path[s.path.length - 1][0]).toBe(10); // chega ao fim da rua
  });
});

describe('cruzamentos que a tile simplificou', () => {
  it('duas ruas retas que se cruzam sem ponto em comum passam a se ligar', async () => {
    const { splitCrossings } = await import('../src/pages/auth/fieldStory');
    const g = emptyGraph();
    link(g, 'h0', [0, 5], 'h1', [10, 5]);
    link(g, 'v0', [5, 0], 'v1', [5, 10]);
    splitCrossings(g);
    const s = coverageWalk(g, (p, q) => Math.hypot(q[0] - p[0], q[1] - p[1]), 'h0')!;
    expect(s.covered[s.covered.length - 1]).toBeCloseTo(20, 6); // percorreu as duas ruas inteiras
  });
});
